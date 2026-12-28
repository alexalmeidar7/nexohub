const encode = (value: string | Uint8Array | ArrayBuffer) => typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value as ArrayBuffer);
(globalThis as { Buffer?: unknown }).Buffer ??= { byteLength: (value: string | Uint8Array) => encode(value).byteLength, from: encode };
