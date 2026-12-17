# ADR-0009: Attachments Stored in D1, Sent with the Message

- **Status:** Accepted
- **Date:** 2026-12-17

## Context
S44 lets users attach images (PNG, JPEG or WebP) and text files (code, Markdown, CSV, JSON) to a message, for server turns and browser-direct turns alike. Attachments are personal data: each must belong to one user, be deleted with its conversation, never be served to anyone else, and reach the model in its provider's own format. The options for storage were:

- **R2:** object storage made for files, with a 10 GB free tier. It needs R2 turned on for the account (which asks for a payment method in the dashboard), a new binding, and a second store to keep consistent with D1: deleting a conversation would also have to delete its objects.
- **D1:** the database the app already uses. One row holds at most 2 MB, and the free plan allows 500 MB per database (10 GB on Workers Paid).

There were also two options for uploading: a separate upload endpoint returning ids, or the files sent with the chat request.

## Decision
- **D1, in an `attachments` table.** Each row has the owner's user id and foreign keys to the conversation and message, with `ON DELETE CASCADE`. Deleting a conversation, a message or the account deletes the attachments in the same transaction, with no second store to clean up.
- **Small enough to fit.** The browser downscales images to at most 1,600 px on the long edge and 1 MB (as JPEG, lowering the quality until they fit). The server refuses anything larger. Text files are at most 200 KB. Images are stored as base64 text, so a row stays well under D1's 2 MB limit.
- **Sent with the message.** `/api/chat` and `/api/conversations/turns` take up to four attachments in the request body. They're validated (type, size, an image's first bytes matching its type), stored with the user message in the same request, and counted against their own rate limit (20 a minute) and in usage. There's no upload endpoint, so there are no orphaned uploads to expire.
- **Served only to the owner.** `GET /api/attachments/:id` looks up the id together with the caller's user id, so anyone else gets the same 404 as a missing id. Responses are `private, no-store` (nothing left in a shared computer's cache), `nosniff` and sandboxed by CSP. Images are shown inline, and text files always download, so nothing attached can run as a page.
- **To the model.** Images go to vision models only, as data URLs for OpenAI-compatible providers and base64 image blocks for Anthropic, through the shared `ChatModel` contract. Text files are fenced in the prompt as untrusted content, like fetched pages (S25). To keep prompts small, images are re-sent from the last three user messages only. Older ones, and all images for a model that can't see, become a one-line note naming the file.

## Consequences
- No new infrastructure, binding or account setting, and deleting is exact.
- D1's size limit becomes the constraint. At a typical 200 to 400 KB per screenshot, the free 500 MB holds about 1,500 images alongside everything else. If attachments outgrow that, the table's `data` column can move to R2 keyed by attachment id, with the same routes, ownership checks and cascade (by deleting objects when rows go). This decision is recorded as RISK-25.
- Images the browser can't decode, or can't shrink below 1 MB, are refused in the composer with a reason.
- Every turn reads the text of all of a conversation's text files, but image bytes only for the last three messages.
