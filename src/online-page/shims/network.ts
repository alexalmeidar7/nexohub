// In the browser the station is reached by its own https address: the browser checks the certificate, there is no search
// in the network and no pinned connection.
export const privateProgramTls = () => ({});
export const pinnedProgramFetch = () => (url: URL, options: RequestInit) => fetch(url, options);
export const discoverLocalServer = async () => null;
export const lastDiscoveredServer = () => null;
export const privateAddress = () => false;
export const WebSocket = globalThis.WebSocket;
export default { privateProgramTls, pinnedProgramFetch, discoverLocalServer, lastDiscoveredServer, privateAddress, WebSocket };
