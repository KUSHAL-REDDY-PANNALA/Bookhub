# BookHub Full Stack

BookHub turns the supplied front-end prototype into a local full-stack web app. It uses the same dark navy/lavender/pink palette.

## Features
- Server-side accounts and sessions; passwords are hashed with bcrypt (never stored as plain text).
- SQLite database for users, books, reviews, saved books, sessions, and activity history.
- Reviews are linked to both a user and a book; each user can update their review for a book.
- History tracks sign-ins, searches, views, saves, unsaves, reviews, and review deletions.
- Search, domain filters, reading level filters, minimum-rating filter, sorting and pagination.
- Broad domains: programming, algorithms, web development, AI/ML, data science, databases, cybersecurity, networks, operating systems, architecture, theory, HCI, cloud, distributed systems, graphics, information retrieval, robotics, electronics, and more.
- A curated seed collection is included. The optional Open Library import can expand the catalogue to around 1,000+ records and stores imported metadata in SQLite.
- Uses generic generated cover artwork when an imported book has no cover. Open Library covers need internet to load.
- No upload/download of copyrighted book files is included in this server edition.

## Requirements
- Node.js 20 or newer
- Internet is needed for `npm install`; optional catalogue import also needs internet.
- Core app works locally after dependencies are installed.

## Setup (macOS / Linux)
1. Extract the ZIP and open the folder in a terminal or VS Code.
2. Install packages:
   ```bash
   npm install
   ```
3. Create `.env` from `.env.example`.
4. Set a strong session secret (at least 32 characters). Example:
   ```bash
   openssl rand -hex 32
   ```
   Paste the output into `SESSION_SECRET` in `.env`.
5. Start:
   ```bash
   npm start
   ```
6. Open `http://localhost:3000`.

## Windows PowerShell
1. Install Node.js 20+.
2. In the extracted folder:
   ```powershell
   npm install
   Copy-Item .env.example .env
   ```
3. Edit `.env` and set `SESSION_SECRET` to a random string of 32+ characters.
4. Run `npm start` and open `http://localhost:3000`.

## Import up to ~5,000 book records
After `npm install`, run:
```bash
npm run seed:books
```
The importer searches Open Library across 60 computer-science and related topics, up to 100 results per request, deduplicates records, and saves them in `data/bookhub.sqlite`. By default, it aims to bring the catalogue total to 5,000 books. The final count depends on search results and deduplication; it cannot guarantee an exact count. Run it again later to add newly available records. This step needs internet. The app itself does not call Open Library on each page load.

## Cosmic background (rotating planet)
- The planet is a real 3-D sphere drawn with WebGL (a small shader in the background script at the bottom of `public/index.html`). Its surface is rotated in 3-D, so it turns with true perspective. One full turn takes 4 minutes (`ROT = 240000`); the live percentage is shown next to the colour dots.
- The colour changes every 5 seconds (`COL = 5000`): each colour is held, then fades into the next during the last 2.2 seconds (`FADE = 2200`). The sky, planet glow, arcs, books and the page panels all fade together.
- Each book flips one page per second, and every 5 seconds the book closes and opens again. The four books start at different points of that cycle.
- There are 10 colours in the cycle: blue, violet, pink, red, orange, gold, lime, green, cyan and black. White is a manual-only choice because mixing a light theme with dark ones would make the text hard to read mid-fade.
- Controls: click a colour dot to hold that colour, **Auto** goes back to cycling (it resumes at the next 5-second step), **Pause** freezes the planet, books and colours.
- To add a colour, add one object to the `RAW` list in the same script (copy an existing entry and change the values). To change the speeds, edit `ROT`, `COL` and `FADE` at the top of the script.
- If the browser has no WebGL, a still planet drawn with CSS is shown instead. With "reduce motion" turned on in the operating system, the scene stays still.

## Free-to-read links (FreeComputerBooks.com)
Every book card and details window has a link to FreeComputerBooks.com, opened in a new tab through `GET /api/books/:id/read` (which also records an `open_free` entry in the user's history).
- **Exact link (green "Read free" button, and the cover is clickable):** used when the title is listed on FreeComputerBooks.com. These are defined in `FREE_BOOKS` in `server.js` and matched by title plus an author keyword.
- **Topic link (dashed "Find free books on this topic" button):** used for every other book, such as most commercial textbooks that have no legal free copy. It opens the matching category page on the site.
- To add more exact links, add a line to `FREE_BOOKS`: `["Book title","author keyword","https://..."]`. Only URLs written in `server.js` are ever used as redirect targets.
- BookHub only links out. It does not host or copy book files.

## Database tables
- `users`: username, display name, bcrypt password hash, created timestamp.
- `books`: title, author, year, domain, level, description, cover URL, ISBN and source.
- `reviews`: user/book relation, 1–5 rating, review text and timestamps.
- `saved_books`: many-to-many user library.
- `user_history`: actions, optional book, search query, details, timestamp.
- `sessions`: server-side login sessions stored in SQLite.

## API overview
- `GET /api/books` supports `q`, `domain`, `level`, `min`, `sort`, `page`, `limit`, `saved`.
- `GET /api/domains`
- `GET /api/books/:id` book details, reviews and current-user state
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET /api/library`, `POST /api/library/:id`
- `POST /api/books/:id/reviews`, `DELETE /api/books/:id/reviews/me`
- `GET /api/history`, `DELETE /api/history`

## Important limitations / production checklist
This is a student project starter, not a finished public production deployment. Before public hosting, add CSRF protection, email verification and password reset, stronger input/output and upload policies if uploads are added, HTTPS, database backups, privacy/retention controls, admin moderation, accessibility tests, and automated tests. Use a unique `SESSION_SECRET`; never commit `.env` or the `data/` folder. Open Library metadata and cover availability are not guaranteed. Follow Open Library's current API and cover usage guidance.


## Expand the catalogue and find book links

From the project folder, run `npm run seed:books -- --target=5000 --pages=20` while connected to the internet. This imports book metadata into `data/bookhub.sqlite` until the total catalogue reaches the target, subject to unique results and API availability. It does not download full ebook files.

Each book card includes a direct Open Library work page when an Open Library ID is available, plus Google Books search links. Other titles link to catalogue searches. Some titles may also have a known free-reading link; availability and borrowing rules are set by the external provider. Metadata and cover images are from Open Library; BookHub does not host ebook files. The importer aims for a total of 5,000 catalogue records (not 5,000 additional records), but the final count depends on search results, deduplication, and provider availability.

## Space theme and colour fade
- The background is a space scene (stars, planet, floating books). Every 10 seconds it fades to the next colour: blue, black, red, white, violet, green. Use the dots at the bottom-left to jump to a colour or pause.
- Timing and colours are in the last `<script>` of `public/index.html` (`INTERVAL`, `T`) and the `:root[data-bg=...]` rules. The fade length is `--fade`.

## Links
- All outbound links are built in `lib/links.js`: the exact Open Library page for imported books, a precise Open Library / Google Books search for the rest, and an official free-reading link for listed titles (`FREE_BOOKS`).
- Run `npm run check:links` (needs internet) to test every free link and a sample of Open Library pages. Fix any `BROKEN` line in `lib/links.js`.
- The catalogue itself is unchanged by these edits: no books are added or removed.

## Free PDFs and the "View" button
Open Library itself does not host book files. Its full texts live on the Internet Archive, and only books that are **public domain or openly licensed** can be downloaded. Most modern computer-science books are still in copyright, so for them Open Library only offers free **lending** (borrow with a free account). BookHub therefore handles three cases:

| Book on Open Library | What the website shows |
|---|---|
| freely accessible (`ebook_access = public`) | **📄 View PDF** (opens the PDF) and a green "PDF" tag |
| lending only (`borrowable`) | **📚 Borrow free & read (Open Library)** and a "Borrow" tag. Nothing is downloaded |
| no ebook | the Open Library / Google Books / free-reading links, as before |

**How to fill the database (run once, then again whenever you import more books):**
1. `npm run seed:books` (you already did this; it needs the Open Library books in the database)
2. `npm run fetch:fulltext -- --limit=40` checks 40 books first so you can see it working
3. `npm run fetch:fulltext -- --download` checks every Open Library book, stores the result in the database (`access`, `ia_id`, `pdf_url`) and downloads each free PDF into `data/pdfs/` (up to 80 MB each, `--max-mb=` to change)

Rules built in: only `archive.org` addresses are used, a file must really start with `%PDF-`, lending-only books are never downloaded, and requests are paced at about one per second. Use `--recheck` to look at books again.

In the website: click a book cover (or "Details & reviews") and press **View PDF**; the new "All books / Free PDF available / Borrow free" filter lists only those books. The PDFs are stored as files in `data/pdfs/` and the database stores the file name; `GET /api/books/:id/view` serves them.
