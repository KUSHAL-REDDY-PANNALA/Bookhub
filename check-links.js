
require("dotenv").config();

const path = require("path");
const fs = require("fs");

const { FREE_BOOKS, FREE_TOPICS, olLink } = require("../lib/links");

const sample = Number(
  (process.argv.find(arg => arg.startsWith("--sample=")) || "--sample=25")
    .split("=")[1]
);

// check link
async function checkLink(url) {
  for (const method of ["HEAD", "GET"]) {
    try {
      const response = await fetch(url, {
        method,
        redirect: "follow",
        headers: {
          "User-Agent": "BookHubLinkChecker/1.0"
        },
        signal: AbortSignal.timeout(20000)
      });

      if (response.ok) return "OK";

      if (method === "GET") {
        return `HTTP ${response.status}`;
      }
    } catch (error) {
      if (method === "GET") {
        return `ERROR ${error.cause?.code || error.message}`;
      }
    }
  }
}

(async () => {
  // Collect links
  const links = [
    ...FREE_BOOKS.map(book => ({
      label: book[0],
      url: book[2]
    })),

    ...[...new Set(Object.values(FREE_TOPICS))].map(url => ({
      label: "Topic page",
      url
    }))
  ];

  const dbFile = path.join(__dirname, "..", "data", "bookhub.sqlite");

  if (sample > 0 && fs.existsSync(dbFile)) {
    const Database = require("better-sqlite3");
    const db = new Database(dbFile, { readonly: true });

    const books = db.prepare(`
      SELECT title, author, source_key, isbn
      FROM books
      WHERE source_key LIKE 'openlibrary:%'
      ORDER BY RANDOM()
      LIMIT ?
    `).all(sample);

    for (const book of books) {
      links.push({
        label: `Open Library: ${book.title}`,
        url: olLink(book).url
      });
    }

    db.close();
  }

  console.log(`Checking ${links.length} links...\n`);

  let brokenLinks = 0;

  for (const link of links) {
    const result = await checkLink(link.url);

    if (result !== "OK") {
      brokenLinks++;

      console.log(`BROKEN  ${link.label}`);
      console.log(`        ${link.url} -> ${result}\n`);
    }
  }

  // Summary
  if (brokenLinks > 0) {
    console.log(
      `${brokenLinks} link(s) need attention. Check lib/links.js for fixes.`
    );
  } else {
    console.log("All checked links are working!");
  }
})();
