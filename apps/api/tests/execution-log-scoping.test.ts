import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import {
    deleteExecutionLogsController,
    updateExecutionLogController,
} from "../src/controllers/execution.logs.controller";
import {
    deleteExecutionLogsByExecutionId as repositoryDeleteExecutionLogsByExecutionId,
    updateExecutionLog as repositoryUpdateExecutionLog,
} from "../../../packages/db/src/repository/execution.logs.repository";

const OWNER_ID = "owner-1";
// execution_logs has a user_id column but no workspace column: a caller from
// another workspace is represented by a different authenticated user id.
const ATTACKER_ID = "user-from-other-workspace";
const LOG_ID = "log-1";
const EXECUTION_ID = "execution-1";

type OwnedLog = {
    id: string;
    executionId: string;
    userId: string;
    status: string;
};

type RecordedCall = { kind: string; where?: unknown; returning?: unknown };

// Captures the predicates built by the real repository at the drizzle layer so
// the tests prove owner scoping reaches SQL, not only the controller boundary.
const clientHarness = vi.hoisted(() => {
    const calls: RecordedCall[] = [];

    function builder(kind: string, result: unknown) {
        const call: RecordedCall = { kind };
        calls.push(call);
        const chain: any = {
            from() {
                return chain;
            },
            where(predicate: unknown) {
                call.where = predicate;
                return chain;
            },
            returning(shape?: unknown) {
                call.returning = shape;
                return chain;
            },
            orderBy() {
                return chain;
            },
            values() {
                return chain;
            },
            set() {
                return chain;
            },
            then(resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) {
                return Promise.resolve(result).then(resolve, reject);
            },
        };
        return chain;
    }

    return {
        calls,
        db: {
            select: () => builder("select", []),
            insert: () => builder("insert", undefined),
            update: () => builder("update", []),
            delete: () => builder("delete", []),
        },
    };
});

vi.mock("../../../packages/db/src/client.js", () => ({ db: clientHarness.db }));

const dbMocks = vi.hoisted(() => ({
    createExecutionLog: vi.fn(),
    updateExecutionLog: vi.fn(),
    getExecutionLogsByExecutionId: vi.fn(),
    deleteExecutionLogsByExecutionId: vi.fn(),
}));

// The fake repository models both contract states: an omitted userId is the
// vulnerable id-only update; a supplied userId is owner-scoped. The delete fake
// returns the deleted row ids so a controller can detect a zero-row no-op.
const store = vi.hoisted(() => ({
    logs: [] as Array<{
        id: string;
        executionId: string;
        userId: string;
        status: string;
    }>,
}));

vi.mock("@neuron/db", () => dbMocks);

type FakeResponse = {
    statusCode: number;
    body: unknown;
    status(code: number): FakeResponse;
    json(payload: unknown): FakeResponse;
};

function makeResponse(): FakeResponse {
    return {
        statusCode: 200,
        body: undefined,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
    };
}

function ownerLog(): OwnedLog {
    return {
        id: LOG_ID,
        executionId: EXECUTION_ID,
        userId: OWNER_ID,
        status: "running",
    };
}

function makeUpdateRequest(userId: string, logId: string) {
    return {
        user: { id: userId },
        params: { logId },
        body: {
            status: "success",
            output: { ok: true },
            error: null,
            durationMs: 12,
        },
    } as unknown as Parameters<typeof updateExecutionLogController>[0];
}

function makeDeleteRequest(userId: string, executionId: string) {
    return {
        user: { id: userId },
        params: { executionId },
        body: {},
    } as unknown as Parameters<typeof deleteExecutionLogsController>[0];
}

function renderedWhere(call: RecordedCall | undefined) {
    expect(call?.where, "repository did not build a where predicate").toBeDefined();
    return new PgDialect().sqlToQuery(call!.where as SQL);
}

beforeEach(() => {
    vi.clearAllMocks();
    clientHarness.calls.length = 0;
    store.logs.splice(0, store.logs.length, ownerLog());

    dbMocks.updateExecutionLog.mockImplementation(
        async (id: string, data: Record<string, unknown>, userId?: string) => {
            const index = store.logs.findIndex(
                (entry) => entry.id === id && (userId === undefined || entry.userId === userId),
            );
            if (index === -1) return undefined;
            const updated = { ...store.logs[index]!, ...data };
            store.logs[index] = updated;
            return updated;
        },
    );
    dbMocks.deleteExecutionLogsByExecutionId.mockImplementation(
        async (userId: string, executionId: string) => {
            const removed = store.logs.filter(
                (entry) => entry.executionId === executionId && entry.userId === userId,
            );
            for (const entry of removed) {
                store.logs.splice(store.logs.indexOf(entry), 1);
            }
            return removed.map(({ id }) => ({ id }));
        },
    );
});

describe("execution log repository owner scoping", () => {
    it("scopes updateExecutionLog to the authenticated userId", async () => {
        await repositoryUpdateExecutionLog(LOG_ID, { status: "success" }, ATTACKER_ID);

        const query = renderedWhere(clientHarness.calls.at(-1));
        expect(query.sql).toContain('"user_id"');
        expect(query.params).toContain(LOG_ID);
        expect(query.params).toContain(ATTACKER_ID);
    });

    it("scopes deleteExecutionLogsByExecutionId to the authenticated userId", async () => {
        await repositoryDeleteExecutionLogsByExecutionId(ATTACKER_ID, EXECUTION_ID);

        const query = renderedWhere(clientHarness.calls.at(-1));
        expect(query.sql).toContain('"user_id"');
        expect(query.params).toContain(EXECUTION_ID);
        expect(query.params).toContain(ATTACKER_ID);
    });

    it("returns deleted ids from the delete query so a no-op can be reported as 404", async () => {
        await repositoryDeleteExecutionLogsByExecutionId(ATTACKER_ID, EXECUTION_ID);

        expect(clientHarness.calls.at(-1)?.returning).toBeDefined();
    });
});

describe("execution log controller cross-user authorization", () => {
    it("returns 404 for a cross-user/cross-workspace PATCH and leaves the owner's row unchanged", async () => {
        const response = makeResponse();

        await updateExecutionLogController(makeUpdateRequest(ATTACKER_ID, LOG_ID), response);

        expect(dbMocks.updateExecutionLog).toHaveBeenCalledWith(
            LOG_ID,
            expect.any(Object),
            ATTACKER_ID,
        );
        expect(response.statusCode).toBe(404);
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("keeps the owner PATCH success status and response shape", async () => {
        const response = makeResponse();

        await updateExecutionLogController(makeUpdateRequest(OWNER_ID, LOG_ID), response);

        expect(dbMocks.updateExecutionLog).toHaveBeenCalledWith(
            LOG_ID,
            expect.any(Object),
            OWNER_ID,
        );
        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({
            id: LOG_ID,
            executionId: EXECUTION_ID,
            userId: OWNER_ID,
            status: "success",
            output: { ok: true },
            error: null,
            finishedAt: expect.any(Date),
            durationMs: 12,
        });
    });

    it("returns 404 for a cross-user/cross-workspace DELETE and leaves the owner's row unchanged", async () => {
        const response = makeResponse();

        await deleteExecutionLogsController(makeDeleteRequest(ATTACKER_ID, EXECUTION_ID), response);

        expect(dbMocks.deleteExecutionLogsByExecutionId).toHaveBeenCalledWith(
            ATTACKER_ID,
            EXECUTION_ID,
        );
        expect(response.statusCode).toBe(404);
        expect(store.logs).toEqual([ownerLog()]);
    });

    it("keeps the owner DELETE success status and response shape", async () => {
        const response = makeResponse();

        await deleteExecutionLogsController(makeDeleteRequest(OWNER_ID, EXECUTION_ID), response);

        expect(response.statusCode).toBe(200);
        expect(response.body).toEqual({ message: "Execution logs deleted" });
        expect(store.logs).toEqual([]);
    });
});
