
const fs = require("fs");
const path = require("path");


const NEW_COLUMNS = {
  ia_id: "TEXT",
  access: "TEXT",
  pdf_url: "TEXT",
  pdf_file: "TEXT",
  ft_checked: "TEXT",
};

// Internet Archive 
const SAFE_ARCHIVE_ID = /^[A-Za-z0-9._-]+$/;
const SAFE_PDF_NAME = /^[A-Za-z0-9._-]+\.pdf$/;

// Database


function ensureFulltextSchema(db) {
  const existing = db
    .prepare("PRAGMA table_info(books)")
    .all()
    .map((column) => column.name);

  for (const [name, type] of Object.entries(NEW_COLUMNS)) {
    if (!existing.includes(name)) {
      db.exec(`ALTER TABLE books ADD COLUMN ${name} ${type}`);
    }
  }

  db.exec("CREATE INDEX IF NOT EXISTS idx_books_access ON books(access)");
}

// Open Library 

//https
function isArchiveUrl(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && /(^|\.)archive\.org$/.test(hostname);
  } catch {
    return false;
  }
}


//access
function accessOf(doc) {
  const access = String(doc.ebook_access || "").toLowerCase();
  const ids = Array.isArray(doc.ia)
    ? doc.ia.filter((id) => SAFE_ARCHIVE_ID.test(id))
    : [];

  if (ids.length && (access === "public" || access === "borrowable")) {
    return { access, ia: ids };
  }

  return { access: "none", ia: [] };
}

// PDF-Encrypn
function isReadablePdf(file) {
  const name = file.name || "";
  const format = file.format || "";

  return (
    /\.pdf$/i.test(name) &&
    !/_(bw|encrypted)\./i.test(name) &&
    !/Encrypted/i.test(format)
  );
}

// Picking
function pickPdf(meta, id) {
  const pdfs = (meta?.files || []).filter(isReadablePdf);

  const best =
    pdfs.find((file) => /Text PDF/i.test(file.format || "")) ||
    pdfs.find((file) => /PDF/i.test(file.format || "")) ||
    pdfs[0];

  if (!best) return null;

  // Encode name
  const fileName = encodeURIComponent(best.name).replace(/%2F/g, "/");

  return `https://archive.org/download/${id}/${fileName}`;
}

// Viewing 

// Decide

function viewTarget(book, pdfDir) {
  if (book.pdf_file && SAFE_PDF_NAME.test(book.pdf_file)) {
    const filePath = path.join(pdfDir, book.pdf_file);
    const isInsideDir = filePath.startsWith(pdfDir + path.sep);

    if (isInsideDir && fs.existsSync(filePath)) {
      return { type: "file", path: filePath };
    }
  }

  if (book.pdf_url && isArchiveUrl(book.pdf_url)) {
    return { type: "redirect", url: book.pdf_url };
  }

  return null;
}

module.exports = {
  ensureFulltextSchema,
  isArchiveUrl,
  accessOf,
  pickPdf,
  viewTarget,
};