
require("dotenv").config();

const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const dataDir = path.join(__dirname, "..", "data");
fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, "bookhub.sqlite"));
db.pragma("journal_mode = WAL");

// Create the books table.
db.exec(`
  CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_key TEXT UNIQUE,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT 'Unknown author',
    year INTEGER,
    domain TEXT NOT NULL DEFAULT 'Computer Science',
    level TEXT NOT NULL DEFAULT 'Intermediate',
    description TEXT NOT NULL DEFAULT '',
    cover_url TEXT,
    isbn TEXT,
    source TEXT NOT NULL DEFAULT 'curated',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )
`);

// Search topics and their BookHub categories.
const topics = [
  ["computer science", "Computer Science"],
  ["computer programming", "Programming"],
  ["algorithms", "Algorithms"],
  ["data structures", "Algorithms"],
  ["web development", "Web Development"],
  ["javascript", "Web Development"],
  ["html css", "Web Development"],
  ["php web programming", "Web Development"],
  ["artificial intelligence", "Artificial Intelligence"],
  ["machine learning", "AI & Machine Learning"],
  ["deep learning neural networks", "AI & Machine Learning"],
  ["natural language processing", "AI & Machine Learning"],
  ["computer vision", "AI & Machine Learning"],
  ["data science", "Data Science"],
  ["statistics data analysis", "Data Science"],
  ["big data", "Data Science"],
  ["database systems", "Databases"],
  ["sql", "Databases"],
  ["nosql databases", "Databases"],
  ["cybersecurity", "Cybersecurity"],
  ["cryptography", "Cybersecurity"],
  ["network security", "Cybersecurity"],
  ["computer networks", "Computer Networks"],
  ["internet protocols tcp ip", "Computer Networks"],
  ["operating systems", "Operating Systems"],
  ["linux", "Operating Systems"],
  ["unix programming", "Operating Systems"],
  ["software engineering", "Software Engineering"],
  ["software testing", "Software Engineering"],
  ["agile software development", "Software Engineering"],
  ["design patterns", "Software Engineering"],
  ["computer architecture", "Computer Architecture"],
  ["embedded systems", "Computer Architecture"],
  ["mathematics for computer science", "Mathematics for Computing"],
  ["discrete mathematics", "Mathematics for Computing"],
  ["linear algebra", "Mathematics for Computing"],
  ["numerical analysis", "Mathematics for Computing"],
  ["human computer interaction", "Human-Computer Interaction"],
  ["user interface design", "Human-Computer Interaction"],
  ["cloud computing", "Cloud Computing"],
  ["devops", "Cloud Computing"],
  ["distributed systems", "Distributed Systems"],
  ["parallel computing", "Distributed Systems"],
  ["computer graphics", "Computer Graphics"],
  ["game programming", "Computer Graphics"],
  ["information retrieval", "Information Retrieval"],
  ["programming languages", "Programming Languages"],
  ["python programming", "Programming Languages"],
  ["java programming", "Programming Languages"],
  ["c programming language", "Programming Languages"],
  ["c++ programming", "Programming Languages"],
  ["compilers", "Programming Languages"],
  ["functional programming", "Programming Languages"],
  ["theory of computation", "Theory of Computing"],
  ["automata formal languages", "Theory of Computing"],
  ["robotics", "Robotics"],
  ["electronics", "Electronics"],
  ["digital logic design", "Electronics"],
  ["internet of things", "Electronics"],
  ["bioinformatics", "Data Science"],
  ["blockchain", "Distributed Systems"]
];

// Read command-line options.
const args = Object.fromEntries(
  process.argv.slice(2).map(arg =>
    arg.replace(/^--/, "").split("=")
  )
);

const TARGET = Number(args.target || 5000);
const PAGES = Number(args.pages || 20);

const SKIP_TITLES = /\b(proceedings|journal|conference|symposium|workshop|catalogue?|lecture notes|annual report|bulletin|newsletter|magazine|exam(?:ination)? papers?|past papers?)\b/i;

// Normalize titles for duplicate checking.
function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Guess the book's difficulty level.
function guessLevel(title) {
  if (/\b(introduc|beginner|first|learn|dummies|primer|basics?|head first|getting started|essentials|crash course|for kids|made easy|step by step)\w*/i.test(title)) {
    return "Beginner";
  }

  if (/\b(advanced|theory|handbook|mathematical|rigorous|research|comprehensive|principles|foundations?|internals|architecture of|engineering of)\b/i.test(title)) {
    return "Advanced";
  }

  return "Intermediate";
}

// Prepare the insert query.
const insertBook = db.prepare(`
  INSERT OR IGNORE INTO books (
    source_key,
    title,
    author,
    year,
    domain,
    level,
    description,
    cover_url,
    isbn,
    source
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'openlibrary')
`);

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Fetch search results with retries.
async function getJson(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": "BookHubStudentProject/1.2 (catalog import; educational project)"
        },
        signal: AbortSignal.timeout(25000)
      });

      if (response.ok) {
        return await response.json();
      }

      if (response.status !== 429 && response.status < 500) {
        throw new Error(`HTTP ${response.status}`);
      }
    } catch (error) {
      if (attempt === 3) {
        throw error;
      }
    }

    await wait(1500 * attempt);
  }

  throw new Error("Open Library could not be reached after several attempts");
}

// Count books in the database.
function getBookCount() {
  return db.prepare("SELECT COUNT(*) AS total FROM books").get().total;
}

(async () => {
  const seenKeys = new Set();
  const seenTitles = new Set();

  // Load existing titles.
  const existingBooks = db.prepare("SELECT title FROM books").all();

  for (const book of existingBooks) {
    seenTitles.add(normalize(book.title));
  }

  const startingCount = getBookCount();

  const booksPerTopic = Math.max(
    5,
    Math.ceil((TARGET - startingCount) / topics.length)
  );

  let added = 0;
  let skipped = 0;
  let failed = 0;

  console.log(`Catalogue currently has ${startingCount} books.`);
  console.log(`Target: ${TARGET}`);
  console.log(`Search topics: ${topics.length}`);
  console.log(`Pages per topic: ${PAGES}\n`);

  // Import books topic by topic.
  for (let page = 1; page <= PAGES && getBookCount() < TARGET; page++) {
    for (const [topic, domain] of topics) {
      if (getBookCount() >= TARGET) {
        break;
      }

      try {
        const url =
          "https://openlibrary.org/search.json?q=" +
          encodeURIComponent(topic) +
          "&language=eng&limit=100&page=" +
          page +
          "&fields=key,title,author_name,first_publish_year,cover_i,isbn,subject";

        const data = await getJson(url);
        let topicAdded = 0;

        for (const book of data.docs || []) {
          if (getBookCount() >= TARGET || topicAdded >= booksPerTopic) {
            break;
          }

          const title = String(book.title || "")
            .trim()
            .replace(/\s+/g, " ");

          const key = String(book.key || "");
          const year = Number(book.first_publish_year) || null;
          const normalizedTitle = normalize(title);

          // Skip invalid or duplicate records.
          if (
            !title ||
            title.length < 4 ||
            title.length > 140 ||
            !key ||
            !year ||
            seenKeys.has(key) ||
            SKIP_TITLES.test(title) ||
            seenTitles.has(normalizedTitle)
          ) {
            skipped++;
            continue;
          }

          seenKeys.add(key);
          seenTitles.add(normalizedTitle);

          const author = (book.author_name || ["Unknown author"])
            .slice(0, 3)
            .join(", ")
            .slice(0, 200);

          const isbn = (book.isbn || []).find(value =>
            /^\d{10}(\d{3})?$/.test(value)
          ) || null;

          const coverUrl = book.cover_i
            ? `https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg`
            : null;

          const subjects = [
            ...new Set(
              (book.subject || [])
                .map(subject => String(subject).trim())
                .filter(subject => subject.length > 2 && subject.length < 40)
            )
          ].slice(0, 4);

          let description = `${title} by ${author.split(",")[0]} (first published ${year}).`;

          if (subjects.length > 0) {
            description += ` Subjects: ${subjects.join(", ")}.`;
          } else {
            description += ` Imported for the ${domain} topic.`;
          }

          const result = insertBook.run(
            `openlibrary:${key}`,
            title,
            author,
            year,
            domain,
            guessLevel(title),
            description.slice(0, 500),
            coverUrl,
            isbn
          );

          topicAdded += result.changes;
        }

        added += topicAdded;

        console.log(
          `Page ${page} | ${topic}: added ${topicAdded} books (total: ${getBookCount()})`
        );
      } catch (error) {
        failed++;

        console.warn(
          `Could not import "${topic}" on page ${page}: ${error.message}`
        );
      }

      await wait(1000);
    }
  }

  // Show the import summary.
  const finalCount = getBookCount();

  console.log("\nBook import completed.");
  console.log("----------------------");
  console.log(`New books added: ${added}`);
  console.log(`Duplicates or unwanted records skipped: ${skipped}`);
  console.log(`Failed requests: ${failed}`);
  console.log(`Total books in catalogue: ${finalCount}`);

  if (finalCount < TARGET) {
    console.log("\nThe target hasn't been reached yet. Try running:");
    console.log("npm run seed:books -- --pages=30 --target=5000");
  }

  console.log("\nBook details and covers are provided by Open Library.");
  console.log("Records are saved in the local SQLite database.");

  db.close();
})();
