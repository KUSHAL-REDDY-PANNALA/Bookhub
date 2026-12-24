
require("dotenv").config();

const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const {
  ensureFulltextSchema,
  accessOf,
  pickPdf
} = require("../lib/fulltext");

// options
function getArg(name, defaultValue) {
  const option = process.argv.find(arg => arg.startsWith(`--${name}=`));
  return option ? option.split("=").slice(1).join("=") : defaultValue;
}

const LIMIT = Number(getArg("limit", 0));
const BATCH = Number(getArg("batch", 20));
const MAX_MB = Number(getArg("max-mb", 80));

const DOWNLOAD = process.argv.includes("--download");
const RECHECK = process.argv.includes("--recheck");

// database
const DATA_DIR = path.join(__dirname, "..", "data");
const PDF_DIR = path.join(DATA_DIR, "pdfs");

fs.mkdirSync(PDF_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, "bookhub.sqlite"));

db.pragma("journal_mode = WAL");
ensureFulltextSchema(db);

const headers = {
  "User-Agent": "BookHubStudentProject/1.2 (free full-text check; contact: your-email@example.com)"
};

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Fetch data from Open Library or Internet Archive.

async function getJson(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(30000)
      });

      if (response.ok) {
        return await response.json();
      }

      if (response.status !== 429 && response.status < 500) {
        return null;
      }
    } catch (error) {
      if (attempt === 3) {
        return null;
      }
    }

    await wait(1500 * attempt);
  }

  return null;
}

// Save the access information returned by Open Library.
const updateBook = db.prepare(`
  UPDATE books
  SET access = ?,
      ia_id = ?,
      pdf_url = COALESCE(?, pdf_url),
      ft_checked = CURRENT_TIMESTAMP
  WHERE id = ?
`);

const SEARCH_FIELDS = "key,ia,ebook_access,has_fulltext";

// Large search
async function findBooks(keys) {
  const results = new Map();

  const query = "key:(" +
    keys.map(key => `"${key}"`).join(" OR ") +
    ")";

  const data = await getJson(
    `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}&fields=${SEARCH_FIELDS}&limit=${keys.length}`
  );

  for (const book of (data?.docs || [])) {
    results.set(book.key, book);
  }

  // Combine search
  if (results.size === 0 && keys.length > 1) {
    for (const key of keys) {
      const data = await getJson(
        `https://openlibrary.org/search.json?q=key:${encodeURIComponent(key)}&fields=${SEARCH_FIELDS}&limit=1`
      );

      for (const book of (data?.docs || [])) {
        results.set(book.key, book);
      }

      await wait(1000);
    }
  }

  return results;
}

// Internet-Search
async function findPdf(archiveIds) {
  for (const archiveId of archiveIds.slice(0, 3)) {
    const metadata = await getJson(
      `https://archive.org/metadata/${encodeURIComponent(archiveId)}`
    );

    await wait(400);

    const pdfUrl = pickPdf(metadata, archiveId);

    if (pdfUrl) {
      return {
        id: archiveId,
        url: pdfUrl
      };
    }
  }

  return null;
}

// Download a PDF 
async function downloadPdf(book) {
  const fileName = `${book.id}.pdf`;
  const filePath = path.join(PDF_DIR, fileName);

  // Reuse the file if it has already been downloaded.
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 1000) {
    return fileName;
  }

  const response = await fetch(book.pdf_url, {
    headers,
    redirect: "follow",
    signal: AbortSignal.timeout(180000)
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const maxBytes = MAX_MB * 1048576;
  const contentLength = Number(response.headers.get("content-length") || 0);

  if (contentLength > maxBytes) {
    throw new Error(
      `File is ${(contentLength / 1048576).toFixed(0)} MB, exceeding the ${MAX_MB} MB limit`
    );
  }

  const buffer = Buffer.from(await response.arrayBuffer());

  if (buffer.length > maxBytes) {
    throw new Error("File exceeds the size limit");
  }

  // Make sure the downloaded file is actually a PDF.
  if (buffer.slice(0, 5).toString() !== "%PDF-") {
    throw new Error("Downloaded file is not a valid PDF");
  }

  fs.writeFileSync(filePath, buffer);

  return fileName;
}

(async () => {
  // Recheck
  const query = `
    SELECT id, source_key, title
    FROM books
    WHERE source_key LIKE 'openlibrary:/works/%'
    ${RECHECK ? "" : "AND ft_checked IS NULL"}
    ORDER BY id
    ${LIMIT ? `LIMIT ${LIMIT}` : ""}
  `;

  const books = db.prepare(query).all();

  console.log(
    `Checking ${books.length} books on Open Library (batch size: ${BATCH})...\n`
  );

  const stats = {
    public: 0,
    borrowable: 0,
    none: 0,
    pdf: 0,
    downloaded: 0,
    failed: 0
  };

  // Batchwise processs
  for (let i = 0; i < books.length; i += BATCH) {
    const batch = books.slice(i, i + BATCH);

    const keys = batch.map(book => book.source_key.slice(12));
    const foundBooks = await findBooks(keys);

    for (const book of batch) {
      const key = book.source_key.slice(12);
      const record = foundBooks.get(key) || {};

      const { access, ia } = accessOf(record);

      let pdf = null;

      // Book avaialbility
      if (access === "public") {
        pdf = await findPdf(ia);
      }

      const finalAccess = pdf
        ? "public"
        : access === "public"
          ? "none"
          : access;

      const archiveId = pdf
        ? pdf.id
        : ia[0] || null;

      updateBook.run(
        finalAccess,
        archiveId,
        pdf ? pdf.url : null,
        book.id
      );

      if (pdf) {
        stats.public++;
        stats.pdf++;

        console.log(`  PDF   ${book.title}`);
      } else if (access === "borrowable") {
        stats.borrowable++;
      } else {
        stats.none++;
      }
    }

    await wait(1000);

    // Show progress after every ten batches.
    if ((i / BATCH) % 10 === 9) {
      console.log(
        `  Progress: ${Math.min(i + BATCH, books.length)}/${books.length} books checked`
      );
    }
  }

  // Download PDF
  if (DOWNLOAD) {
    const availablePdfs = db.prepare(`
      SELECT id, title, pdf_url
      FROM books
      WHERE access = 'public'
        AND pdf_url IS NOT NULL
        AND (pdf_file IS NULL OR pdf_file = '')
    `).all();

    console.log(
      `\nDownloading ${availablePdfs.length} free PDFs to data/pdfs...\n`
    );

    for (const book of availablePdfs) {
      try {
        const fileName = await downloadPdf(book);

        db.prepare(`
          UPDATE books
          SET pdf_file = ?
          WHERE id = ?
        `).run(fileName, book.id);

        stats.downloaded++;

        console.log(`  Saved: ${book.title}`);
      } catch (error) {
        stats.failed++;

        console.log(`  Skipped: ${book.title} - ${error.message}`);
      }

      await wait(1500);
    }
  }

  // Result
  console.log("\nBook availability check completed.");
  console.log("-----------------------------------");
  console.log(`Free PDFs found: ${stats.pdf}`);
  console.log(`Available for borrowing only: ${stats.borrowable}`);
  console.log(`No free copy found: ${stats.none}`);

  if (DOWNLOAD) {
    console.log(`PDFs downloaded: ${stats.downloaded}`);
    console.log(`Downloads skipped: ${stats.failed}`);
  }

  console.log("\nBooks with free PDFs will show a View PDF button on the website.");
  console.log("Books available for borrowing will link to their Open Library borrow page.");

  db.close();
})();
