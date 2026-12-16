// Capability ports (interfaces) shared by the Worker and the client (docs/ARCHITECTURE.md §3). Each
// arrives with the slice that first needs it, together with its contract test suite in ./__contracts__.
export type { ConnectionTester, ConnectionTestResult } from "./connection-tester";
export type { SealedSecret, SecretVault } from "./vault";
