import { createNode } from "@neuron/nodes-sdk";
import { BaseNodeConfig, getBaseConfig } from "@neuron/shared";

export interface DelayNodeConfig extends BaseNodeConfig {
    timeout?: { enabled: boolean; durationMs: number };
}

export const delayNode = createNode<DelayNodeConfig>({
    type: "Logic.Delay",

    template: {
        key: "delay",
        label: "Delay",
        description: `
            Pauses workflow execution for a specified duration. Useful for rate limiting,
            cooling down, or introducing intentional delays in workflow processing.
        `.trim(),
        category: "Logic",
        icon: "Clock",

        defaultConfig: {
            timeout: { enabled: true, durationMs: 1000 },
            ...getBaseConfig("Delay Node"),
        },
    },

    schema: {
        type: "object",
        properties: {
            timeout: {
                type: "object",
                properties: {
                    enabled: { type: "boolean" },
                    durationMs: { type: "integer" },
                },
                required: ["enabled"],
            },
        },
        required: [],
    },
});
