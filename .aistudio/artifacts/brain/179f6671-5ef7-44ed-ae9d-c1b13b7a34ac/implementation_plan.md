# Student Certificate Portal — Implementation Plan

A full-stack web application for **Velammal College of Engineering and Technology, Madurai** that lets students upload event certificate PDFs and lets faculty securely search, sort, review, edit, delete, download, and export reports across all classes—backed by server-only Cloud Firestore and multi-account Google Drive storage.

## User Review & Critical Decisions

> [!IMPORTANT]
> All four clarifying questions are confirmed, along with all nine suggested defaults from your attached Build Plan PDF. Review this blueprint and click **Proceed** to start building.

- **Build Plan Defaults (Confirmed)**:
  - Admin manages the master list of departments and sections.
  - Any faculty member can import students, add batches, edit student sections, reset student passwords, and assign connected Drive accounts to classes. Only the admin adds/removes faculty, resets faculty passwords, manages department/section lists, and connects/disconnects Google Drive accounts.
  - Faculty sign in using **Staff ID** and password.
  - Duplicate roll numbers during Excel import are skipped and reported clearly; existing students are not overwritten.
  - Deleting a certificate moves its file to Google Drive's trash (recoverable for a limited window) and logs the change.
  - Multiple prize checkboxes (for example, I Prize and II Prize for different events) are allowed on one submission; *Participation Only* cannot be combined with any prize.
  - Future event dates are blocked on both client and server.
  - Designed cleanly for up to ~3,000 students and ~5,000 certificates per year while staying within free-tier quotas.
- **Database & Hosting Strategy (Confirmed)**: Your own Firebase project will be accessed exclusively by the Node.js server using the Firebase Admin SDK (via Application Default Credentials or service account environment configuration), while Firestore security rules deny all direct browser access.
- **Google Drive Storage Strategy (Confirmed)**: Multiple personal Gmail accounts connected by the admin using your own Google Cloud OAuth app with the narrow `drive.file` permission. Tokens are encrypted at rest on the server and never exposed to browsers.
- **Preview & Secrets Readiness**: Because you will supply your own Firebase and Google OAuth credentials, the server will document all required environment variables clearly (with zero hardcoded keys) and include a safe, guided setup status check and step-by-step instructions for Firebase, Google OAuth ("In production" publishing), Render free-tier hosting, and the owner-only admin password reset script.

## 1. Overview & Core Concept

- **What It Does**: Replaces scattered folders and emails with a single college portal where students submit PDF certificates once (with validated event details) and faculty inspect, audit, filter, zip-download, and export Excel reports in seconds.
- **Target Audience**:
  - **Students** (~3,000 across batches such as 2024–2028, 2025–2029, 2026–2030) submitting certificates from phones or laptops.
  - **Faculty** viewing, verifying, editing, downloading, and reporting on student achievements across all classes.
  - **Admin** (initial faculty account) governing faculty accounts, departments/sections, and connected Google Drive storage accounts.
- **Key Value**: Enforces consistent IST file naming, prevents overwrites and unauthorized deletions, distributes storage across multiple free 15 GB Gmail Drives per class, and keeps every PDF private behind server-verified login.

## 2. User Experience & Visual Design

### Key User Flows

1. **Branded Login Pages (`/student/login` and `/faculty/login`)**:
   - Centered VCET logo directly above the large, bold heading **Velammal College of Engineering and Technology, Madurai** and subtitle **Student Certificate Portal**, sized cleanly for both phone screens and desktop monitors.
   - Separate Student (Roll Number + Password) and Faculty (Staff ID + Password) sign-in pages with smooth navigation between them and inline lockout/validation feedback.
   - First-run Admin Setup flow activates only when no admin exists yet and no bootstrap secret overrides it, locking automatically once claimed.
2. **Mandatory Password Change Gate**:
   - Students logging in with their initial password, or any user whose password was reset to a temporary password, are routed immediately to a clean password-change screen before accessing any portal features.
   - Every signed-in user can also update their own password anytime from their account panel.
3. **Student Portal (Mobile-First)**:
   - Displays read-only student identity strip (Name, Roll Number, Department, Batch, Section).
   - **Upload Certificate**: Single-column focused form with host college, event checkboxes + "Any Other" text input, prize checkboxes (auto-enforcing mutual exclusion with *Participation Only*), From Date and To Date pickers (blocking future dates and To < From; auto-mirroring From Date for one-day events), drag-and-drop/file picker restricted to PDF ≤ 10 MB, and a real upload progress bar using `XMLHttpRequest` progress events.
   - **My Certificates**: Clean list of only the student's own submitted certificates with a built-in PDF viewer modal, strictly read-only (no edit, replace, or delete actions).
4. **Faculty & Admin Portal**:
   - **Certificates Dashboard**: Compact high-density table (and stacked card view on narrow mobile screens) defaulting to **upload time, oldest first**. Live search (roll number or name), multi-criteria filters (batch, department, section, event type, prize, date range), column sorting (upload time, roll number, name, batch, class, event type, prize, from date — asc/desc), row checkboxes for batch selection, inline PDF preview button, single PDF download, Edit modal, confirmation-gated Delete modal (explaining Drive trash recovery), **Download ZIP** (selected or all filtered PDFs with an ordered index spreadsheet), and **Export Excel** with the exact 15 required columns including login-protected portal File Links.
   - **Students & Import**: Drag-and-drop Excel upload for bulk student account creation with live row validation preview, duplicate/error report table (downloadable/copyable), manual edit for changing a student's section or details, and one-click temporary password reset.
   - **Classes, Batches & Drive Storage**: Admin connects/disconnects multiple personal Gmail accounts via Google OAuth popup flow showing account email, connection status, and Drive storage usage. Faculty assign a connected Drive account to each `Department / Batch / Section` class and add new batches as needed.
   - **Change Log**: Filterable audit trail showing who created, edited, deleted, reset passwords, or modified storage assignments—with before/after details and IST timestamps.
   - **Faculty & Departments (Admin Only)**: Add/remove faculty accounts, reset faculty passwords to a temporary password, and add/edit departments and sections.

### Visual Identity & Theme

- **Aesthetic Direction**: Clean, authoritative academic light theme—sharp, calm, institutional clarity inspired by modern university administrative consoles.
- **Color Palette & Mood** *(drawn from the attached VCET logo)*:
  - *Dominant Canvas (60%)*: Crisp pure white (`#FFFFFF`) and cool porcelain (`#F6F8FB`) background canvas.
  - *Structural Surfaces (30%)*: Soft slate hairline dividers (`#E2E8F0`), quiet secondary panels (`#F1F5F9`), deep ink text (`#0F172A`), and muted secondary metadata (`#475569`).
  - *Brand Accent (10%)*: **VCET Cobalt Blue** (`#1E4D92` primary, `#163A70` hover) for primary CTAs, active navigation states, and focus rings; restrained **VCET Warm Saffron** (`#D9601A`) strictly for subtle highlights; semantic state colors (`#15803D` green, `#B45309` amber, `#B91C1C` crimson) always paired with clear text labels.
- **Typography & Hierarchy**:
  - *Display & Navigation*: `Plus Jakarta Sans` (SemiBold 600 / Bold 700, `text-wrap: balance` on headings).
  - *Body & Forms*: `DM Sans` (Regular 400 / Medium 500, 14–16px comfortable readability).
  - *Identifiers & Tables*: `JetBrains Mono` with `tabular-nums` strictly for Roll Numbers, Staff IDs, IST timestamps, file sizes, and renamed PDF filenames so columns align crisply.
- **Component Styling & Layout**:
  - Single-elevation flat surfaces with subtle 1px hairline borders—no nested "cards within cards," no thick left accent bars, no decorative pulsing dots, and no pill-box clutter for static metadata (dates, departments, events, and prizes render as clean unboxed text with `·` separators).
  - Desktop workspace uses a 240px left navigation sidebar + concise top bar (contextual page title + primary action). Mobile switches cleanly to a compact sticky header + bottom navigation bar with ≥ 44px touch targets (keeping combined sticky chrome under 15% of viewport height).
- **Interactive Feedback & Motion**:
  - Crisp 150–200ms fade/translate page transitions using compositor-only `opacity` and `transform` properties (respecting `prefers-reduced-motion`).
  - Upload progress bar showing real byte upload percentage plus server processing phase ("Uploading PDF → Saving to Google Drive → Recording certificate").
  - Skeleton rows while loading, purposeful empty states with next actions, clear inline error banners, and non-blocking success/error toasts.

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Server-Only Firestore with In-Memory Cache**
  - *Chosen Approach*: All Firestore reads/writes happen strictly on the Node.js server via Firebase Admin SDK. Security rules deny all direct client access. The server maintains an indexed in-memory cache of certificate metadata and class lists (invalidated on every write) and executes search, sort, and filtering in memory.
  - *Why*: Eliminates client tampering risks and dramatically reduces Firestore reads to stay well under the 50,000 daily free-tier read limit (even with thousands of records and frequent faculty filtering).
  - *Alternatives Considered*: Browser-side Firestore queries—rejected because custom student Roll Number login, multi-account Drive tokens, and strict quota efficiency belong behind server-side control.
- **Decision 2: Password Hashing & Brute-Force Protection**
  - *Chosen Approach*: Salted `scrypt` hashing (built into Node.js `crypto`, with timing-safe comparison and zero native C++ build fragility), per-account failed-login tracking that locks the account for 15 minutes after 5 failed attempts, plus per-IP rate limiting on login endpoints.
  - *Why*: Strong memory-hard hashing that deploys smoothly on Render's free Node.js tier without native binary compilation failures, protecting against credential stuffing and password guessing.
- **Decision 3: Multi-Account Google Drive via Popup OAuth & `drive.file`**
  - *Chosen Approach*: Admin connects multiple personal Gmail accounts using your Google Cloud OAuth app (`drive.file` scope + offline refresh token). Tokens are encrypted with AES-256-GCM using a server-side master encryption key before saving to Firestore. Uploads run inside a safety sequence: verify Drive connection & quota → ensure `Department/Batch/Section` folder path → upload renamed PDF → write Firestore record. If the Firestore write fails, the newly uploaded Drive file is automatically deleted.
  - *Why*: Keeps all PDFs private (never public links), avoids requesting full Drive access, survives server restarts, prevents partial/orphaned records, and works seamlessly with the OAuth "In production" setting so tokens do not expire after 7 days.
- **Decision 4: Private File Streaming & Safe File Naming**
  - *Chosen Approach*: Every PDF is checked on the server for `.pdf` extension, MIME type, `%PDF-` header bytes, and ≤ 10 MB size. Files are renamed strictly in `Asia/Kolkata` (IST) to `DDMMYY_ROLLNO_HH-MM-SS.pdf` with automatic `_2`, `_3` collision suffixes (atomic reservation per class folder). Both student viewing and faculty viewing/Excel File Links route through authenticated `/api/certificates/:id/file` endpoints that stream bytes from Drive with zero public sharing.
  - *Why*: Blocks spoofed file uploads, enforces exact IST audit naming without overwrites, and ensures faculty File Links in exported Excel spreadsheets always require faculty sign-in.
- **Decision 5: Client Session Security**
  - *Chosen Approach*: Server-signed opaque sessions stored server-side (persisted in Firestore so logins survive restarts and can be invalidated immediately on password change or faculty removal), delivered via `HttpOnly; Secure; SameSite=None` cookies (for cross-origin preview compatibility) with strict Origin validation on state-changing routes and `app.set('trust proxy', 1)`.

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```text
┌────────────────────────────────────────────────────────────────────────┐
│                     React SPA (Vite + Tailwind v4)                     │
│  ┌──────────────────────┐  ┌───────────────────┐  ┌─────────────────┐  │
│  │  Branded Auth Views  │  │  Student Portal   │  │ Faculty / Admin │  │
│  │  · Student Login     │  │  · Upload Form    │  │ · Dashboard     │  │
│  │  · Faculty Login     │  │  · My Certs       │  │ · Student Excel │  │
│  │  · Password Change   │  │  · PDF Viewer     │  │ · Drive & Class │  │
│  │  · Admin First Setup │  │                   │  │ · Change Log    │  │
│  └──────────┬───────────┘  └─────────┬─────────┘  └────────┬────────┘  │
└─────────────┼────────────────────────┼─────────────────────┼───────────┘
              │   HTTPS /api/* + Cookie Session + Origin Check
              ▼
┌────────────────────────────────────────────────────────────────────────┐
│               Node.js Express Server (Single Service)                  │
│  ┌───────────────────┐  ┌────────────────────┐  ┌───────────────────┐  │
│  │ Auth & RBAC Guard │  │ Cache & Reporting  │  │ Drive Sync Engine │  │
│  │ · scrypt hashing  │  │ · Sort/Filter/Find │  │ · AES-256 tokens  │  │
│  │ · Lockout & rate  │  │ · ZIP + Index sheet│  │ · Folder tree     │  │
│  │ · Session store   │  │ · Excel (.xlsx)    │  │ · Quota & rollback│  │
│  └─────────┬─────────┘  └─────────┬──────────┘  └────────┬──────────┘  │
└────────────┼──────────────────────┼──────────────────────┼─────────────┘
             ▼                      ▼                      ▼
┌──────────────────────┐  ┌──────────────────┐  ┌────────────────────────┐
│   Cloud Firestore    │  │   Private PDF    │  │ Google Drive API v3    │
│ (Admin SDK only;     │  │ Stream Proxy     │  │ (Multiple Gmail OAuth  │
│  rules deny browser) │  │ (auth-gated)     │  │  accounts, drive.file) │
└──────────────────────┘  └──────────────────┘  └────────────────────────┘
```

### Data Model & State (Firestore Collections)

- **`users`**: Faculty and admin accounts (`staffId`, `name`, `email`, `role: 'admin' | 'faculty'`, `passwordHash`, `mustChangePassword`, `failedAttempts`, `lockedUntil`, `createdAt`, `updatedAt`).
- **`students`**: Student accounts (`rollNo` uppercase unique key, `name`, `department`, `batch`, `section`, `passwordHash`, `mustChangePassword`, `failedAttempts`, `lockedUntil`, `createdAt`, `updatedAt`).
- **`sessions`**: Server-side login sessions (`tokenHash`, `userId`, `role`, `expiresAt`, `createdAt`) so sessions can be revoked instantly on password reset, logout, or account removal.
- **`settings`**: Single config document storing editable `departments[]`, `sections[]`, `batches[]` (seeded with `2024-2028`, `2025-2029`, `2026-2030`), and `adminInitialized`.
- **`driveAccounts`**: Connected Gmail storage accounts (`email`, `displayName`, `encryptedRefreshToken`, `status: 'connected' | 'disconnected'`, `storageUsedBytes`, `storageLimitBytes`, `lastCheckedAt`, `connectedBy`).
- **`classMappings`**: Links each `Department__Batch__Section` key to a `driveAccountId` and caches the created Drive folder IDs (`departmentFolderId`, `batchFolderId`, `sectionFolderId`).
- **`certificates`**: Metadata for every uploaded certificate (`serialId`, `rollNo`, `studentName`, `department`, `batch`, `section`, `hostCollege`, `events[]`, `otherEventText`, `prizes[]`, `fromDate`, `toDate`, `fileName`, `driveAccountId`, `driveFileId`, `fileSizeBytes`, `uploadedAtIso`, `uploadDateIst`, `uploadTimeIst`, `updatedAt`, `updatedBy`).
- **`auditLogs`**: Immutable history of actions (`timestampIst`, `actorId`, `actorName`, `actorRole`, `action`, `targetType`, `targetId`, `summary`, `changes[]`).

### Interactive Component & State Mapping

- **Auth & Password Flows**: Separate Student & Faculty forms validate credentials against `/api/auth/student/login` and `/api/auth/faculty/login`, showing exact remaining-attempt or lockout messages. Forced password change intercepts navigation until `/api/auth/change-password` succeeds and clears `mustChangePassword`.
- **Upload Form**: Reads student profile from session (locking Name, Roll Number, Batch, Department, Section). Enforces client-side + server-side validation for required fields, *Participation Only* vs prize checkboxes, non-future dates, `toDate >= fromDate`, and PDF ≤ 10 MB magic-byte inspection. Tracks real upload progress and surfaces Drive connection/space errors clearly without saving partial records.
- **Faculty Dashboard**: Requests filtered/sorted rows from `/api/certificates` (powered by the server cache). Keeps active filters, sort field, sort direction, search query, and selected IDs synchronized with single-PDF view/download, ZIP download (with generated index sheet matching the active sort order), and Excel export. Edit modal mutates metadata and writes an audit log entry; Delete modal demands explicit confirmation before trashing the Drive file and removing the record.
- **Excel Student Import**: Parses uploaded `.xlsx`/`.xls`/`.csv` files on the server, validates headers and each row against departments/batches/sections and existing roll numbers, returns structured valid/invalid/duplicate counts, and commits only valid new rows with hashed initial passwords.
- **Drive OAuth & Class Mapping**: Uses a server-generated authorization URL opened in a popup window directly against Google (`GET /api/drive/oauth/url` → `GET /auth/callback` & `/auth/callback/`), validated by single-use CSRF `state` and browser-bound nonce cookie. Displays connection status and storage usage per connected Gmail account and lets faculty map classes cleanly.

### Key Security Safeguards

- All secrets (Firebase credentials, Google OAuth Client ID/Secret, token encryption key, optional initial admin secret) live strictly in server environment variables documented in `.env.example`—never exposed to browser bundles or hardcoded.
- All database access is server-side with strict role checks on every `/api/*` endpoint (students can only read their own certificates and upload; faculty/admin routes reject student sessions with HTTP 403; admin-only routes reject non-admin faculty).
- Uploaded PDFs are validated by content signature (`%PDF-`), strictly streamed with `Content-Disposition` sanitization and `X-Content-Type-Options: nosniff`, and never made publicly readable on Google Drive.
- Owner-only admin password reset CLI script updates the admin hash directly in Firestore using server credentials and revokes active admin sessions, requiring a change on next login if marked temporary.

### Step-by-Step Build Order

1. Project scaffolding: full-stack Express + Vite server, VCET theme tokens & typography, `.env.example`, Firestore Admin SDK layer + cache + deny-all `firestore.rules`, and owner-only admin reset CLI script.
2. Auth, RBAC, password hashing/lockout, first-run admin setup, Student & Faculty branded login pages with VCET logo, forced password change flow, and admin faculty/department management.
3. Excel student account importer with validation report, duplicate handling, student list editing, and student password resets.
4. Multi-account Google Drive OAuth flow (encrypted server tokens), connection/quota status view, folder path builder, and class-to-Drive assignment UI.
5. Student upload form with IST file naming, collision protection, progress bar, atomic rollback safety, and student read-only certificate list + PDF viewer.
6. Faculty dashboard with server-cached search/sort/filter, private PDF streaming viewer, edit/delete confirmation flows, audit change log, ZIP export with index sheet, and Excel export with login-protected File Links.
7. Final build, lint, security review, responsive polish, and complete setup guide for Firebase, Google OAuth ("In production"), Render free tier, and limits/costs.
