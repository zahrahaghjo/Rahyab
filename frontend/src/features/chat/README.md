# chat

All conversation-related UI and logic belongs in this folder.

Examples:
- Conversation list and message view
- Message components and message composer
- Chat-specific loading, empty, and error states
- Conversation and message hooks and types

Define regular API endpoints in `src/api`. If chat uses SSE or streaming, keep connection management and parsing in an appropriate API/service layer. UI components should consume the resulting state and events rather than implementing duplicate stream connections.
