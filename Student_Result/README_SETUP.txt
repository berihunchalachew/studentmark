# Student Result Portal — Complete Starter Package

This package contains:
- `Code.gs`: Google Apps Script backend, student OTP/session API, Telegram bot webhook, admin review API.
- `student.html`: student portal frontend.
- `admin.html`: administrator dashboard for Telegram ID-card review and admin account management.

## 1. Important assumptions
1. Your existing course/section tabs remain unchanged.
2. Every course tab has headers in row 1 and records from row 2.
3. Column A header is exactly `Student ID`.
4. There is a column whose header is exactly `password`.
5. The same student ID may occur in different course tabs; the unique key is CourseSheet + Student ID.
6. Assessment columns may differ. The portal reads them dynamically and excludes the password column.
7. Students must start the Telegram bot and submit an ID-card photo. Admins manually compare it with official university information before approving.

## 2. Create shared sheets
Create these tabs in the same Google Spreadsheet, with exactly these row-1 headers (or run `setupSystem()` to create them automatically):

### Courses
`CourseSheet | DisplayName | IsActive | SortOrder`

Example rows:
`SEng3052-A | Operating Systems - Section A | TRUE | 1`

Add one row for each course/section sheet that students can access. `CourseSheet` must exactly match the tab name.

### TelegramVerification
`RequestID | StudentID | CourseSheet | TelegramChatID | PhotoFileID | Status | SubmittedAt | ReviewedBy | ReviewedAt | ReviewNotes | RowVersion`

### StudentTelegramLinks
`StudentKey | StudentID | CourseSheet | TelegramChatID | VerifiedAt | VerifiedBy | IsActive`

### OTP
`OTPId | StudentKey | Purpose | OTPHash | ExpiresAt | Attempts | IsUsed | CreatedAt | UsedAt`

### Sessions
`TokenHash | StudentKey | StudentID | CourseSheet | CreatedAt | ExpiresAt | IsRevoked`

### AdminUsers
`AdminID | Username | PasswordHash | Salt | Role | Status | CreatedAt | CreatedBy`

### AdminSessions
`TokenHash | AdminID | Role | CreatedAt | ExpiresAt | IsRevoked`

### AuditLog
`LogID | ActorID | ActorRole | Action | TargetID | Details | CreatedAt`

### BotState
`ChatID | Step | StudentID | CourseSheet | UpdatedAt`

Do not add these shared headers to your existing course tabs.

## 3. Google Drive folder
Create a private Drive folder for student ID-card images. Do not share it publicly. Copy its folder ID.

## 4. Apps Script setup
1. Open the Google Spreadsheet → Extensions → Apps Script.
2. Replace the editor content with `Code.gs`.
3. In Project Settings → Script Properties, add:
   - `SPREADSHEET_ID` = the spreadsheet ID
   - `TELEGRAM_BOT_TOKEN` = token from BotFather
   - `DRIVE_FOLDER_ID` = private Drive folder ID
   - `WEB_APP_URL` = deployed `/exec` URL (add after first deployment)
   - `TELEGRAM_WEBHOOK_SECRET` = a long random secret string (at least 32 random characters; do not share it)
4. Save.
5. Run `setupSystem()` manually and authorize permissions. It creates/checks all shared tabs.
6. Add your course/section tab names to `Courses`.
7. Run `bootstrapSuperAdmin("your_username", "a-long-unique-password")` once from the Apps Script editor. Use a password of at least 10 characters. It refuses to run if an admin already exists.
8. Deploy → New deployment → Web app:
   - Execute as: Me
   - Who has access: Anyone
9. Copy the `/exec` URL. Set it as `WEB_APP_URL` in Script Properties.
10. Run `setTelegramWebhook()` once and authorize it.
11. In both HTML files replace `PASTE_YOUR_APPS_SCRIPT_WEB_APP_EXEC_URL_HERE` with the `/exec` URL.

Whenever you change backend code, create a new deployment version (Deploy → Manage deployments → Edit → New version).

## 5. Telegram bot conversation
1. Student opens the bot and sends `/start`.
2. Bot asks for Student ID.
3. Bot asks for the exact CourseSheet name listed in `Courses`.
4. Bot asks for a clear photo of the university ID card.
5. The request is saved as PENDING. The chat ID is not linked to the student yet.
6. Admin signs into `admin.html`, opens the request, checks the photo against official records, and approves or rejects it.
7. Only after approval is the Telegram Chat ID linked. OTP can then be sent to that Telegram chat.

## 6. Student portal
Host `student.html` on a static web host (or serve it through your existing frontend host). Select course, enter Student ID, request OTP, and enter the Telegram code. A successful OTP creates a 12-hour server-side session. Use OTP for first login or account recovery; after setting a password, returning students can sign in with Student ID + password. Password change requires an authenticated session.

Existing SHA-256 password values are accepted once and upgraded to a salted iterative hash after a successful password change. The default password `123456` is detected for first-login warning. The OTP proves control of the approved Telegram chat; it does not independently prove that the person is the student.

## 7. Admin portal
Host `admin.html` on a static web host. Sign in with the bootstrap Super Admin account. Super Admin can create multiple Admin/Super Admin accounts and disable accounts. Admins can review Telegram verification requests. Admin sessions last 8 hours.

## 8. Test plan
1. Test `getCourses` and confirm only active courses appear.
2. Use a test student row in a course sheet. Confirm Student ID is in column A.
3. Start the Telegram bot and submit the test Student ID, exact sheet name, and test ID-card image.
4. Sign in to the admin portal and approve the request.
5. From the student portal request OTP. Confirm it arrives in the correct Telegram chat.
6. Enter an incorrect OTP several times; then test a valid OTP.
7. Confirm result data displays all dynamic assessment columns but never displays `password`.
8. Change password, log out, request another OTP, and sign in again.
9. Test a second admin reviewing the same pending request; only one should succeed because the request status/version is checked under a script lock.
10. Test rejected request and resubmission.

## 9. Security and deployment cautions
- This is a testable starter implementation, not a security-audited production service.
- Apps Script + Google Sheets is suitable for a controlled pilot, but it has execution quotas, latency, and concurrency limits. For a large student population, move authentication and records to a proper database/backend.
- The password hash uses repeated SHA-256 with a per-user salt because Apps Script has no native Argon2/bcrypt implementation. It is better than plain SHA-256 but is not equivalent to Argon2id/bcrypt/scrypt.
- Protect the spreadsheet and Drive folder. Do not share either publicly.
- Restrict who can edit the Apps Script project and deployment.
- Never paste the Telegram bot token or webhook secret into HTML or send them to students. The webhook checks the secret query parameter configured by `setTelegramWebhook()`.
- The current admin portal returns the ID-card photo as base64 only after an authenticated admin request. Keep the Drive folder private.
- The browser files call the Apps Script web app directly. If your browser reports CORS or preflight errors, host a same-origin proxy or use a hosting setup that supports Apps Script web-app requests; do not make the spreadsheet public to solve CORS.
- Add stronger operational controls before real deployment: email alerts, rate limiting across IP/device, periodic cleanup of expired OTP/session rows, backup, privacy notice/retention policy, and independent security review.
- OTP request throttling is per student key; repeated attempts are limited per OTP. This starter does not implement robust global/IP-based abuse throttling.
- A user who submits a forged ID-card image must be rejected. For uncertain matches, verify in person or through official records.

## 10. Troubleshooting
- `Missing Script Property`: check the exact property name and save it.
- `Missing sheet`: run `setupSystem()`.
- `Header mismatch`: do not rename/reorder the shared tab headers; restore the exact header row.
- Bot does not respond: check `WEB_APP_URL`, rerun `setTelegramWebhook()`, and check Apps Script Executions.
- Photo not visible: ensure the script account owns/accesses the private Drive folder and has Drive permission.
- OTP not delivered: confirm the student has an APPROVED row in `StudentTelegramLinks`, and that the bot token is correct.
