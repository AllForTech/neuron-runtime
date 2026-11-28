
import { eq, and, asc } from "drizzle-orm";
import {NewExecutionLog} from "../types";
import {executionLogs} from "../schemas";
import {db} from "../client.js";

export async function createExecutionLog(data: NewExecutionLog) {
    const [log] = await db.insert(executionLogs).values(data as any).returning();
    return log;
}


export async function updateExecutionLog(
    id: string,
    data: Partial<NewExecutionLog>,
    userId?: string
) {
    const [updated] = await db
        .update(executionLogs)
        .set(data)
        .where(
            userId === undefined
                ? eq(executionLogs.id, id)
                : and(eq(executionLogs.id, id), eq(executionLogs.userId, userId))
        )
        .returning();

    return updated;
}


export async function getExecutionLogsByExecutionId(
    userId: string,
    executionId: string
) {
    return db
        .select()
        .from(executionLogs)
        .where(
            and(
                eq(executionLogs.executionId, executionId),
                eq(executionLogs.userId, userId)
            )
        )
        .orderBy(asc(executionLogs.order));
}


export async function deleteExecutionLogsByExecutionId(
    userId: string,
    executionId: string
) {
    return db
        .delete(executionLogs)
        .where(
            and(
                eq(executionLogs.executionId, executionId),
                eq(executionLogs.userId, userId)
            )
        )
        .returning({ id: executionLogs.id });
}