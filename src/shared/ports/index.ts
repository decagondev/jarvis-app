// Capability ports (interfaces) shared by the Worker and the client: ChatModel, ModelCatalog,
// SpeechToText, TextToSpeech, SecretVault, Tool, ... (docs/ARCHITECTURE.md §3). Each arrives with the
// slice that first needs it, together with its contract test suite in ./__contracts__.
export {};
