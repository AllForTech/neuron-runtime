import express from "express";
import cors from "cors";
import rateLimit from 'express-rate-limit';
import {publicExecutionRateLimit} from "./schemas/execution-rate-limit.js";
import {
    authenticatedExecutionRateLimit,
    createCorsOptions,
    parseAllowedOrigins,
    payloadTooLargeErrorHandler,
} from "./schemas/api-hardening.js";

import workflowRoutes from "./routes/workflow.routes.js";
import secretRoutes from "./routes/vault.route";
import deploymentRoutes from "./routes/deployment.route";
import executionRoute from "./routes/execution.route";
import workspaceRoute from "./routes/workspace.route";

const app = express();

// Exact-match, fail-closed CORS policy defined in a testable schema seam.
const allowedOrigins = parseAllowedOrigins(process.env.CORS_ALLOWED_ORIGINS);
app.use(cors(createCorsOptions(allowedOrigins)));

// Bound JSON request bodies before they reach any controller. The default is
// deliberately small; override only with a conscious deployment decision.
const JSON_BODY_LIMIT = process.env.JSON_BODY_LIMIT ?? "1mb";
app.use(express.json({ limit: JSON_BODY_LIMIT }));

const saveLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    message: { error: "Too many save requests. Please wait a moment." }
});

app.use('/api/v1/workflows/:id/graph', saveLimiter);

const publicExecutionLimiter = rateLimit(publicExecutionRateLimit);

// Authenticated execution policy is defined alongside the other hardening seams.
const authenticatedExecutionLimiter = rateLimit(authenticatedExecutionRateLimit);

// Mount your routes under paths
app.use("/api/v1/workflows", workflowRoutes);
app.use('/api/v1/workspaces',workspaceRoute);
app.use('/api/v1/secrets', secretRoutes);
app.use('/api/v1/execute/workflow', publicExecutionLimiter);
app.use('/api/v1/execute/workflow', deploymentRoutes);
app.post('/api/v1/executions', authenticatedExecutionLimiter);
app.use('/api/v1/executions', executionRoute);
// app.use('/auth/slack', slackRoutes);


app.use(payloadTooLargeErrorHandler);

app.use((err: any, req: any, res: any, next: any) => {
    console.error(`[Global Error]: ${err.message}`);

    // Default to 500 if no status is set
    const status = err.status || 500;

    res.status(status).json({
        error: "Internal Server Error",
        message: process.env.NODE_ENV === 'development' ? err.message : "An unexpected error occurred."
    });
});

// Health check
app.get("/", (req, res) => res.send("API is running"));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`Server listening on port ${PORT}`);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
    // Application continues running instead of crashing
});

process.on('uncaughtException', (err) => {
    console.error('CRITICAL: Uncaught Exception:', err);

    // orchestrator restart a "clean" instance.
    // process.exit(1);
});