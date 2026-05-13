# Security Specification for TeleStore AI

## Data Invariants
1. A file must belong to a user (`userId`).
2. A folder must belong to a user (`userId`).
3. Users can only access their own files/folders unless a file is marked `isPublic`.
4. Chat IDs must be validated as strings.
5. All timestamps (`createdAt`) must be server-generated.

## The Dirty Dozen Payloads
1. **Identity Spoofing**: Attempt to create a folder with someone else's `userId`.
2. **Resource Poisoning**: Create a file with a 1MB string as the `name`.
3. **Privilege Escalation**: Attempt to update `userId` of an existing file.
4. **Orphaned Write**: Create a file in a `folderId` that doesn't exist or belongs to another user.
5. **Unauthorized Read**: Attempt to `get` a private file belonging to another user.
6. **Query Scraping**: `list` all files in the system without filtering by `userId`.
7. **Shadow Field**: Add `isAdmin: true` to a user profile.
8. **Bypassing Immutability**: Changing `createdAt` on a file update.
9. **Timestamp Spoofing**: Sending a client-side date instead of `request.time`.
10. **ID Injection**: Using a complex string with malicious characters as a document ID.
11. **Public/Private Leak**: Setting a file to `isPublic: false` but still allowing everyone to read it.
12. **Recursive Cost Attack**: A query that forces the rules to perform expensive `get()` calls in a loop.

## Test Runner
(I will implement `firestore.rules.test.ts` to verify these.)
