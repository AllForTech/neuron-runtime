import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const LEASED_SOURCES = [
    "src/services/supabase/supabase.services.ts",
    "src/application/internal-execution.service.ts",
    "src/engine/services/executionLogger.ts",
    "src/engine/node.registry.ts",
    "src/engine/node-registrys/llm.node.ts",
];
const RAW_CONSOLE = /\bconsole\s*\.\s*(?:log|error|warn|info|debug|dir|trace)\s*\(/;

const TOKEN_SECRET = "nrn_live_abcdef123456";
const BEARER_SECRET = `Bearer sk-abcdefghijklmnopqrstuvwxyz`;
// Benign markers prove full objects reach neither logger arguments nor stdout.
const PAYLOAD_MARKER = "sentinel-output-payload-content";
const RESPOND_MARKER = "sentinel-respond-body";
const SCHEMA_MARKER = "sentinel-schema-description";

const fakes = vi.hoisted(() => ({
    getUser: vi.fn(),
    createExecution: vi.fn(),
    executeWorkflow: vi.fn(),
    updateExecutionStatus: vi.fn(),
    createExecutionLog: vi.fn(),
    updateExecutionLog: vi.fn(),
    workflowRuntimeBroadcast: vi.fn(),
    generateText: vi.fn(),
    outputObject: vi.fn((schema: unknown) => schema),
    createGoogleGenerativeAI: vi.fn(() => () => "test-model"),
}));

vi.mock("@neuron/auth", () => ({
    supabase: { auth: { getUser: fakes.getUser } },
}));

vi.mock("@neuron/db", () => ({
    createExecutionLog: fakes.createExecutionLog,
    updateExecutionLog: fakes.updateExecutionLog,
    workflowRuntimeBroadcast: fakes.workflowRuntimeBroadcast,
}));

vi.mock("ai", () => ({
    generateText: fakes.generateText,
    Output: { object: fakes.outputObject },
}));

vi.mock("@ai-sdk/google", () => ({
    createGoogleGenerativeAI: fakes.createGoogleGenerativeAI,
}));

import { logger } from "@neuron/shared";
import { getUserFromRequest } from "../src/services/supabase/supabase.services";
import { InternalExecutionService } from "../src/application/internal-execution.service";
import {
    logNodeExecutionEnd,
    logNodeExecutionStart,
} from "../src/engine/services/executionLogger";
import { nodeRegistry } from "../src/engine/node.registry";
import { llmNodeExecutor } from "../src/engine/node-registrys/llm.node";

const capturedConsole: string[] = [];

function render(value: unknown): string {
    if (typeof value === "string") return value;
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    return inspect(value, { depth: 8 });
}

let restoreConsole: () => void;
let loggerSpies: Array<ReturnType<typeof vi.spyOn>>;

beforeEach(() => {
    vi.clearAllMocks();
    capturedConsole.length = 0;
    const capture = (...args: unknown[]) => {
        capturedConsole.push(args.map(render).join(" "));
    };
    const methods = ["log", "dir", "error", "warn", "info", "debug"] as const;
    const consoleSpies = methods.map((method) =>
        vi.spyOn(console, method).mockImplementation(capture),
    );
    restoreConsole = () => consoleSpies.forEach((spy) => spy.mockRestore());
    loggerSpies = ["error", "warn", "info", "debug"].map((method) =>
        vi.spyOn(logger, method as keyof typeof logger),
    );
    fakes.workflowRuntimeBroadcast.mockReturnValue({ dispatch: vi.fn(async () => undefined) });
});

afterEach(() => {
    restoreConsole();
    vi.restoreAllMocks();
});

function printed(): string {
    return capturedConsole.join("\n");
}

describe("API engine/service console redaction", () => {
    it("has no raw console calls in the leased engine/service sources", () => {
        const offenders = LEASED_SOURCES.filter((relativePath) =>
            RAW_CONSOLE.test(readFileSync(join(apiDir, relativePath), "utf8")),
        );
        expect(offenders).toEqual([]);
    });

    it("routes auth errors through the redacting logger instead of printing the raw message", async () => {
        fakes.getUser.mockRejectedValue(new Error(`401 token ${TOKEN_SECRET} rejected`));

        const user = await getUserFromRequest({
            headers: { authorization: `Bearer ${TOKEN_SECRET}` },
        } as any);

        const errorSpy = loggerSpies[0]!;
        restoreConsole();

        expect(user).toBeNull();
        expect(errorSpy).toHaveBeenCalled();
        expect(errorSpy.mock.calls[0]?.[0]).toBe("Auth");
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(printed()).toContain("[REDACTED]");
    });

    it("routes internal execution failures through the redacting logger and still records failure status", async () => {
        fakes.createExecution.mockResolvedValue({ id: "execution-1" });
        fakes.executeWorkflow.mockRejectedValue(new Error(`failed with ${TOKEN_SECRET}`));
        fakes.updateExecutionStatus.mockResolvedValue({ id: "execution-1" });

        const service = new InternalExecutionService({
            executeWorkflow: fakes.executeWorkflow,
            createExecution: fakes.createExecution,
            updateExecutionStatus: fakes.updateExecutionStatus,
        });
        const accepted = await service.start({
            workflowId: "workflow-1",
            userId: "user-1",
            graph: { nodes: [], edges: [] },
            request: {},
        });
        await vi.waitFor(() => expect(fakes.updateExecutionStatus).toHaveBeenCalled());

        const errorSpy = loggerSpies[0]!;
        restoreConsole();

        expect(accepted).toEqual({ ok: true, executionId: "execution-1" });
        expect(errorSpy).toHaveBeenCalled();
        expect(errorSpy.mock.calls[0]?.[0]).toBe("InternalExecution");
        expect(JSON.stringify(errorSpy.mock.calls[0])).toContain("workflow-1");
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(fakes.updateExecutionStatus).toHaveBeenCalledWith(
            expect.objectContaining({
                executionId: "execution-1",
                status: "failed",
                result: `failed with ${TOKEN_SECRET}`,
            }),
            "workflow-1",
        );
    });

    it("routes execution telemetry start and end failures through the redacting logger", async () => {
        fakes.createExecutionLog.mockRejectedValue(new Error(`db rejected ${BEARER_SECRET}`));
        fakes.updateExecutionLog.mockRejectedValue(new Error(`update failed ${TOKEN_SECRET}`));

        await expect(
            logNodeExecutionStart({
                runId: "run-1",
                nodeId: "node-1",
                input: { apiKey: TOKEN_SECRET },
                userId: "user-1",
                nodeType: "http",
                workflowId: "workflow-1",
                nodeLabel: "HTTP",
            }),
        ).rejects.toThrow(BEARER_SECRET);

        await expect(
            logNodeExecutionEnd({
                logId: "log-1",
                output: { apiKey: TOKEN_SECRET },
                error: `failed ${TOKEN_SECRET}`,
                duration: 10,
            }, "workflow-1", "node-1"),
        ).rejects.toThrow(TOKEN_SECRET);

        const errorSpy = loggerSpies[0]!;
        restoreConsole();

        expect(errorSpy).toHaveBeenCalledTimes(2);
        expect(errorSpy.mock.calls[0]?.[0]).toBe("ExecutionLogger");
        expect(JSON.stringify(errorSpy.mock.calls[0])).toContain("run-1");
        expect(JSON.stringify(errorSpy.mock.calls[1])).toContain("log-1");
        expect(Object.keys(errorSpy.mock.calls[0]?.[3] ?? {}).sort()).toEqual([
            "nodeId",
            "runId",
            "workflowId",
        ]);
        expect(Object.keys(errorSpy.mock.calls[1]?.[3] ?? {}).sort()).toEqual([
            "logId",
            "nodeId",
            "workflowId",
        ]);
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(printed()).not.toContain(BEARER_SECRET);
    });

    it("redacts processed output payloads and respond-node configs while preserving their results", async () => {
        const debugSpy = loggerSpies[3]!;

        const processed = await nodeRegistry.outputNode({
            node: {
                id: "output-1",
                config: {
                    template: JSON.stringify({
                        apiKey: TOKEN_SECRET,
                        message: "ok",
                        marker: PAYLOAD_MARKER,
                    }),
                    format: { type: "json", minify: false },
                    delivery: {},
                    includeMetadata: false,
                    label: "Output",
                },
            },
        });

        const response = await nodeRegistry.respondNode({
            node: {
                config: {
                    statusCode: 201,
                    body: { ok: true, marker: RESPOND_MARKER },
                    headers: {
                        Authorization: BEARER_SECRET,
                        "X-Diagnostic-Marker": RESPOND_MARKER,
                    },
                },
            },
            inputs: {},
        });

        restoreConsole();

        expect(processed).toContain("ok");
        expect(processed).toContain(PAYLOAD_MARKER);
        expect(response).toMatchObject({
            __isTerminal: true,
            status: 201,
            body: { ok: true, marker: RESPOND_MARKER },
            headers: { Authorization: BEARER_SECRET, "X-Diagnostic-Marker": RESPOND_MARKER },
        });
        expect(debugSpy).toHaveBeenCalled();

        const outputContext = debugSpy.mock.calls.find(
            (call) => call[1] === "Output node payload processed",
        )?.[2] as Record<string, unknown> | undefined;
        const respondContext = debugSpy.mock.calls.find(
            (call) => call[1] === "Respond node config received",
        )?.[2] as Record<string, unknown> | undefined;
        expect(outputContext).toBeDefined();
        expect(respondContext).toBeDefined();
        expect(outputContext).toMatchObject({ nodeId: "output-1", formatType: "json" });
        expect(respondContext).toMatchObject({ statusCode: 201 });
        // Pin the bounded contract: debug contexts carry IDs/counts only, never full objects.
        expect(Object.keys(outputContext!).sort()).toEqual([
            "formatType", "includeMetadata", "nodeId", "payloadLength",
        ]);
        expect(Object.keys(respondContext!).sort()).toEqual([
            "headerCount", "nodeId", "statusCode",
        ]);
        for (const context of [outputContext!, respondContext!]) {
            expect(Object.values(context).every((value) =>
                value === null || value === undefined ||
                ["string", "number", "boolean"].includes(typeof value),
            )).toBe(true);
        }
        for (const forbidden of ["processedPayload", "template", "nodeConfig", "body", "headers"]) {
            expect(Object.keys(outputContext!)).not.toContain(forbidden);
            expect(Object.keys(respondContext!)).not.toContain(forbidden);
        }
        for (const call of debugSpy.mock.calls) {
            expect(JSON.stringify(call)).not.toContain(PAYLOAD_MARKER);
            expect(JSON.stringify(call)).not.toContain(RESPOND_MARKER);
            expect(JSON.stringify(call)).not.toContain(TOKEN_SECRET);
            expect(JSON.stringify(call)).not.toContain(BEARER_SECRET);
        }
        expect(JSON.stringify(outputContext)).not.toContain(PAYLOAD_MARKER);
        expect(JSON.stringify(respondContext)).not.toContain(RESPOND_MARKER);
        expect(JSON.stringify(outputContext)).not.toContain(TOKEN_SECRET);
        expect(JSON.stringify(respondContext)).not.toContain(BEARER_SECRET);
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(printed()).not.toContain(BEARER_SECRET);
        expect(printed()).not.toContain(PAYLOAD_MARKER);
        expect(printed()).not.toContain(RESPOND_MARKER);
    });

    it("redacts user-derived LLM output schemas while preserving execution results", async () => {
        fakes.generateText.mockResolvedValue({
            text: "text-result",
            output: { parsed: true },
            usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
            finishReason: "stop",
        });
        const debugSpy = loggerSpies[3]!;

        const result = await llmNodeExecutor({
            node: {
                config: {
                    model: "test-model",
                    systemPrompt: "system",
                    userPrompt: "user",
                    temperature: 0.2,
                    apiKey: "sk-test-secret",
                    jsonMode: true,
                    outputSchema: `{ note: z.string().describe("${TOKEN_SECRET}"), detail: z.string().describe("${SCHEMA_MARKER}") }`,
                },
            },
        } as any);

        restoreConsole();

        expect(result).toMatchObject({ content: { parsed: true }, usage: { totalTokens: 3 } });
        expect(debugSpy).toHaveBeenCalled();

        const schemaContext = debugSpy.mock.calls.find(
            (call) => call[1] === "Dynamic output schema parsed",
        )?.[2] as Record<string, unknown> | undefined;
        expect(schemaContext).toBeDefined();
        expect(schemaContext).toMatchObject({ schemaFieldCount: 2 });
        expect(Object.keys(schemaContext!).sort()).toEqual(["schemaFieldCount"]);
        expect(Object.values(schemaContext!).every((value) => typeof value === "number")).toBe(true);
        expect(Object.keys(schemaContext!)).not.toContain("outputSchema");
        for (const call of debugSpy.mock.calls.filter(
            (call) => call[1] === "Dynamic output schema parsed",
        )) {
            expect(JSON.stringify(call)).not.toContain(TOKEN_SECRET);
            expect(JSON.stringify(call)).not.toContain(SCHEMA_MARKER);
        }
        expect(JSON.stringify(schemaContext)).not.toContain(TOKEN_SECRET);
        expect(JSON.stringify(schemaContext)).not.toContain(SCHEMA_MARKER);
        expect(printed()).not.toContain(TOKEN_SECRET);
        expect(printed()).not.toContain(SCHEMA_MARKER);
    });
});
