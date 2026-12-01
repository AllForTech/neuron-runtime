export function delay(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

export async function runWithTimeout<T>(
    fn: () => Promise<T>,
    timeoutMs?: number
): Promise<T> {
    if (!timeoutMs) return fn();

    return Promise.race([
        fn(),
        new Promise<T>((_, reject) => {
            const timer = setTimeout(() => reject(new Error("Execution timeout")), timeoutMs!);
            // Cleanup: reject immediately if the main promise resolves first
            fn().then(() => clearTimeout(timer));
        })
    ]);
}