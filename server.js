// Configuration
require("dotenv").config();

// Dependencies
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const fs = require("fs");

const { freeLink, linksFor } = require("./lib/links");
const fulltext = require("./lib/fulltext");

// Setup
const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, "data");
const PDF_DIR = path.join(DATA_DIR, "pdfs");

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PDF_DIR, { recursive: true });

// Warning
const secret = process.env.SESSION_SECRET;

if (!secret || secret.length < 32) {
  console.warn("WARNING: Set SESSION_SECRET to a random value of at least 32 characters in .env");
}

// Database
const db = new Database(path.join(DATA_DIR, "bookhub.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Schema
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS books (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    source_key  TEXT UNIQUE,
    title       TEXT NOT NULL,
    author      TEXT NOT NULL DEFAULT 'Unknown author',
    year        INTEGER,
    domain      TEXT NOT NULL DEFAULT 'Computer Science',
    level       TEXT NOT NULL DEFAULT 'Intermediate',
    description TEXT NOT NULL DEFAULT '',
    cover_url   TEXT,
    isbn        TEXT,
    source      TEXT NOT NULL DEFAULT 'curated',
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS reviews (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id     INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    rating      INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    review_text TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, book_id)
  );

  CREATE TABLE IF NOT EXISTS saved_books (
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id    INTEGER NOT NULL REFERENCES books(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_id, book_id)
  );

  CREATE TABLE IF NOT EXISTS user_history (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action     TEXT NOT NULL,
    book_id    INTEGER REFERENCES books(id) ON DELETE SET NULL,
    query      TEXT,
    details    TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_books_domain ON books(domain);
  CREATE INDEX IF NOT EXISTS idx_books_title  ON books(title);
  CREATE INDEX IF NOT EXISTS idx_reviews_book ON reviews(book_id);
  CREATE INDEX IF NOT EXISTS idx_history_user ON user_history(user_id, created_at DESC);
`);

// Migration
fulltext.ensureFulltextSchema(db);

// Catalogue
const starterBooks = [
  ["Introduction to Algorithms", "Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein", 2009, "Computer Science", "Advanced", "A comprehensive reference for algorithm design and analysis."],
  ["Grokking Algorithms", "Aditya Bhargava", 2016, "Computer Science", "Beginner", "An illustrated, approachable introduction to algorithms."],
  ["Code: The Hidden Language of Computer Hardware and Software", "Charles Petzold", 1999, "Computer Architecture", "Beginner", "Builds an intuitive understanding of how computers work."],
  ["Computer Systems: A Programmer's Perspective", "Randal E. Bryant, David R. O'Hallaron", 2015, "Computer Architecture", "Intermediate", "Explores the link between programs, processors, memory and systems."],
  ["Operating System Concepts", "Abraham Silberschatz, Peter B. Galvin, Greg Gagne", 2018, "Operating Systems", "Intermediate", "Processes, memory, storage and operating-system design."],
  ["Modern Operating Systems", "Andrew S. Tanenbaum, Herbert Bos", 2014, "Operating Systems", "Advanced", "A detailed look at modern operating-system concepts."],
  ["Computer Networking: A Top-Down Approach", "James Kurose, Keith Ross", 2021, "Computer Networks", "Intermediate", "Networking concepts from applications down to physical links."],
  ["Computer Networks", "Andrew S. Tanenbaum, David J. Wetherall", 2010, "Computer Networks", "Intermediate", "Principles and protocols used in computer networks."],
  ["The C Programming Language", "Brian W. Kernighan, Dennis M. Ritchie", 1988, "Programming", "Intermediate", "The classic concise guide to C programming."],
  ["Effective Java", "Joshua Bloch", 2018, "Programming", "Advanced", "Best practices for robust Java applications."],
  ["Eloquent JavaScript", "Marijn Haverbeke", 2018, "Web Development", "Beginner", "JavaScript fundamentals and practical browser projects."],
  ["You Don't Know JS Yet", "Kyle Simpson", 2020, "Web Development", "Intermediate", "Deep exploration of JavaScript language behaviour."],
  ["Learning Web Design", "Jennifer Niederst Robbins", 2018, "Web Development", "Beginner", "HTML, CSS, responsive design and web fundamentals."],
  ["JavaScript: The Definitive Guide", "David Flanagan", 2020, "Web Development", "Advanced", "A broad reference for JavaScript and browser APIs."],
  ["Designing Data-Intensive Applications", "Martin Kleppmann", 2017, "Databases", "Advanced", "Principles behind reliable, scalable data systems."],
  ["Database System Concepts", "Abraham Silberschatz, Henry Korth, S. Sudarshan", 2019, "Databases", "Intermediate", "Database models, SQL, transactions and database design."],
  ["Learning SQL", "Alan Beaulieu", 2020, "Databases", "Beginner", "A practical introduction to querying relational databases."],
  ["Fundamentals of Database Systems", "Ramez Elmasri, Shamkant Navathe", 2015, "Databases", "Intermediate", "Database modelling, relational theory and implementation."],
  ["Artificial Intelligence: A Modern Approach", "Stuart Russell, Peter Norvig", 2021, "Artificial Intelligence", "Advanced", "Core AI concepts, search, reasoning and learning."],
  ["Hands-On Machine Learning", "Aurélien Géron", 2022, "AI & Machine Learning", "Intermediate", "Practical machine learning workflows with Python."],
  ["Deep Learning", "Ian Goodfellow, Yoshua Bengio, Aaron Courville", 2016, "AI & Machine Learning", "Advanced", "Theory and methods for deep neural networks."],
  ["Python for Data Analysis", "Wes McKinney", 2022, "Data Science", "Intermediate", "Data cleaning and analysis with pandas and NumPy."],
  ["An Introduction to Statistical Learning", "Gareth James, Daniela Witten, Trevor Hastie, Robert Tibshirani", 2021, "Data Science", "Beginner", "Accessible statistical learning with practical examples."],
  ["The Pragmatic Programmer", "Andrew Hunt, David Thomas", 1999, "Software Engineering", "Intermediate", "Practical habits for effective software development."],
  ["Clean Code", "Robert C. Martin", 2008, "Software Engineering", "Intermediate", "Techniques for readable, maintainable code."],
  ["Design Patterns", "Erich Gamma, Richard Helm, Ralph Johnson, John Vlissides", 1994, "Software Engineering", "Advanced", "Reusable object-oriented software design patterns."],
  ["Refactoring", "Martin Fowler", 2018, "Software Engineering", "Intermediate", "Improve the internal structure of code safely."],
  ["The Web Application Hacker's Handbook", "Dafydd Stuttard, Marcus Pinto", 2011, "Cybersecurity", "Advanced", "Security testing concepts for web applications."],
  ["Security Engineering", "Ross Anderson", 2020, "Cybersecurity", "Advanced", "How to build systems that remain secure and dependable."],
  ["Real-World Cryptography", "David Wong", 2021, "Cybersecurity", "Intermediate", "Modern cryptographic concepts explained for practitioners."],
  ["Computer Organization and Design", "David A. Patterson, John L. Hennessy", 2020, "Computer Architecture", "Intermediate", "The hardware/software interface and processor design."],
  ["Discrete Mathematics and Its Applications", "Kenneth H. Rosen", 2018, "Mathematics for Computing", "Beginner", "Logic, sets, graphs, counting and discrete structures."],
  ["Introduction to the Theory of Computation", "Michael Sipser", 2012, "Theory of Computing", "Advanced", "Automata, computability and complexity theory."],
  ["Compilers: Principles, Techniques, and Tools", "Alfred V. Aho, Monica S. Lam, Ravi Sethi, Jeffrey D. Ullman", 2006, "Programming Languages", "Advanced", "Compiler construction and language translation."],
  ["The Linux Programming Interface", "Michael Kerrisk", 2010, "Operating Systems", "Advanced", "Linux system calls, processes and low-level interfaces."],
  ["Head First Design Patterns", "Eric Freeman, Elisabeth Robson", 2020, "Software Engineering", "Beginner", "Visual introduction to common design patterns."],
  ["The Art of Computer Programming", "Donald E. Knuth", 1968, "Algorithms", "Advanced", "A classic, detailed study of algorithms."],
  ["Introduction to Information Retrieval", "Christopher D. Manning, Prabhakar Raghavan, Hinrich Schütze", 2008, "Information Retrieval", "Advanced", "Search engines, indexing and retrieval models."],
  ["Computer Graphics: Principles and Practice", "John F. Hughes et al.", 2013, "Computer Graphics", "Advanced", "Core techniques for rendering and graphics systems."],
  ["The Elements of Statistical Learning", "Trevor Hastie, Robert Tibshirani, Jerome Friedman", 2009, "Data Science", "Advanced", "Statistical learning theory and modelling."],
  ["Learning React", "Alex Banks, Eve Porcello", 2020, "Web Development", "Intermediate", "Building component-based interfaces with React."],
  ["Node.js Design Patterns", "Mario Casciaro, Luciano Mammino", 2020, "Web Development", "Advanced", "Patterns for scalable Node.js applications."],
  ["Fluent Python", "Luciano Ramalho", 2022, "Programming", "Advanced", "Idiomatic Python and the language's data model."],
  ["Automate the Boring Stuff with Python", "Al Sweigart", 2019, "Programming", "Beginner", "Practical Python automation for everyday tasks."],
  ["The Self-Taught Programmer", "Cory Althoff", 2017, "Programming", "Beginner", "A structured introduction to software development."],
  ["Practical Statistics for Data Scientists", "Peter Bruce, Andrew Bruce, Peter Gedeck", 2020, "Data Science", "Intermediate", "Statistical techniques for real data projects."],
  ["Introduction to Machine Learning with Python", "Andreas C. Müller, Sarah Guido", 2016, "AI & Machine Learning", "Intermediate", "Practical supervised and unsupervised learning."],
  ["Reinforcement Learning: An Introduction", "Richard S. Sutton, Andrew G. Barto", 2018, "AI & Machine Learning", "Advanced", "Foundational ideas in reinforcement learning."],
  ["The Design of Everyday Things", "Don Norman", 2013, "Human-Computer Interaction", "Beginner", "Principles of usable design and human-centred systems."],
  ["Don't Make Me Think", "Steve Krug", 2014, "Human-Computer Interaction", "Beginner", "Practical usability principles for websites."],
  ["Introduction to Linear Algebra", "Gilbert Strang", 2016, "Mathematics for Computing", "Intermediate", "Linear algebra concepts used throughout computing."],
  ["The Art of Electronics", "Paul Horowitz, Winfield Hill", 2015, "Electronics", "Advanced", "Practical electronics design and analysis."],
  ["Structure and Interpretation of Computer Programs", "Harold Abelson, Gerald Jay Sussman", 1996, "Programming Languages", "Advanced", "Abstraction, programming paradigms and computational thinking."],
  ["Database Internals", "Alex Petrov", 2019, "Databases", "Advanced", "Storage engines, indexes and distributed database systems."],
  ["SQL Antipatterns", "Bill Karwin", 2010, "Databases", "Intermediate", "Recognise and avoid common database design mistakes."],
  ["Accelerate", "Nicole Forsgren, Jez Humble, Gene Kim", 2018, "Software Engineering", "Intermediate", "Research-based practices for high-performing technology teams."],
  ["The Mythical Man-Month", "Frederick P. Brooks Jr.", 1975, "Software Engineering", "Intermediate", "Lessons on software project management and complexity."],
  ["Computer Security: Principles and Practice", "William Stallings, Lawrie Brown", 2018, "Cybersecurity", "Intermediate", "Security fundamentals, threats, controls and cryptography."],
  ["Network Security Essentials", "William Stallings", 2017, "Cybersecurity", "Intermediate", "Foundations of network and internet security."],
  ["Pattern Recognition and Machine Learning", "Christopher M. Bishop", 2006, "AI & Machine Learning", "Advanced", "Probabilistic methods for pattern recognition."],
  ["The Hundred-Page Machine Learning Book", "Andriy Burkov", 2019, "AI & Machine Learning", "Intermediate", "A concise overview of essential machine-learning ideas."]
];

// Seeding
const insertBook = db.prepare(`
  INSERT OR IGNORE INTO books
    (source_key, title, author, year, domain, level, description, cover_url, isbn, source)
  VALUES
    (@source_key, @title, @author, @year, @domain, @level, @description, @cover_url, @isbn, @source)
`);

const seedBooks = db.transaction(() => {
  for (const [title, author, year, domain, level, description] of starterBooks) {
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    insertBook.run({
      source_key: `curated:${slug}`,
      title,
      author,
      year,
      domain,
      level,
      description,
      cover_url: null,
      isbn: null,
      source: "curated"
    });
  }
});

seedBooks();

// Middleware
app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: false }));

// Sessions
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: DATA_DIR }),
  secret: secret || "development-only-change-this-secret-before-use",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000 // one week
  }
}));

// Static
app.use(express.static(path.join(__dirname, "public")));

// Throttling
app.use("/api/auth", rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false
}));

// Helpers
const currentUser = (req) => req.session.user || null;

function requireAuth(req, res, next) {
  if (!currentUser(req)) {
    return res.status(401).json({ error: "Please log in to use this feature." });
  }
  next();
}

// Logging
const insertHistory = db.prepare(
  "INSERT INTO user_history (user_id, action, book_id, query, details) VALUES (?, ?, ?, ?, ?)"
);

function logHistory(req, action, bookId = null, query = null, details = null) {
  const user = currentUser(req);
  if (user) insertHistory.run(user.id, action, bookId, query, details);
}

// Formatting
function toPublicBook(row) {
  const average = row.review_count ? row.review_avg : null;

  return {
    ...row,
    rating: average == null ? null : Number(average.toFixed(1)),
    review_count: Number(row.review_count || 0),
    ...linksFor(row),
    access: row.access || null,
    has_pdf: !!(row.pdf_file || row.pdf_url),
    borrow_url: row.access === "borrowable" ? linksFor(row).ol_url : null,
    pdf_file: undefined // keep server file names private
  };
}

// Queries
const BOOK_SELECT = `
  SELECT b.*,
    (SELECT COUNT(*) FROM reviews r WHERE r.book_id = b.id) AS review_count,
    (SELECT AVG(r.rating) FROM reviews r WHERE r.book_id = b.id) AS review_avg
  FROM books b
`;

const findBook = db.prepare("SELECT id FROM books WHERE id = ?");

const findReviews = db.prepare(`
  SELECT r.id, r.rating, r.review_text, r.created_at, u.username, u.display_name
  FROM reviews r
  JOIN users u ON u.id = r.user_id
  WHERE r.book_id = ?
  ORDER BY r.updated_at DESC
`);

const findSaved = db.prepare("SELECT 1 FROM saved_books WHERE user_id = ? AND book_id = ?");

// Health
app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

// Domains
app.get("/api/domains", (req, res) => {
  const rows = db.prepare("SELECT DISTINCT domain FROM books ORDER BY domain").all();
  res.json(rows.map((row) => row.domain));
});

// Browsing
app.get("/api/books", (req, res) => {
  const search = String(req.query.q || "").trim().slice(0, 120);
  const domain = String(req.query.domain || "").slice(0, 80);
  const level = String(req.query.level || "").slice(0, 30);
  const minRating = Number(req.query.min || 0);
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(60, Math.max(1, Number(req.query.limit || 24)));
  const user = currentUser(req);

  const filters = [];
  const params = [];

  if (search) {
    filters.push("(b.title LIKE ? OR b.author LIKE ? OR b.description LIKE ? OR b.domain LIKE ?)");
    const term = `%${search}%`;
    params.push(term, term, term, term);
  }
  if (domain) {
    filters.push("b.domain = ?");
    params.push(domain);
  }
  if (level) {
    filters.push("b.level = ?");
    params.push(level);
  }
  if (req.query.access === "pdf") {
    filters.push("(b.pdf_file IS NOT NULL OR b.pdf_url IS NOT NULL)");
  }
  if (req.query.access === "borrow") {
    filters.push("b.access = 'borrowable'");
  }
  if (minRating > 0) {
    filters.push("(SELECT AVG(r.rating) FROM reviews r WHERE r.book_id = b.id) >= ?");
    params.push(minRating);
  }
  if (req.query.saved === "1" && user) {
    filters.push("b.id IN (SELECT book_id FROM saved_books WHERE user_id = ?)");
    params.push(user.id);
  }
  if (req.query.mine === "1" && user) {
    filters.push("b.source = 'user' AND b.id IN (SELECT book_id FROM user_history WHERE user_id = ? AND action = 'upload')");
    params.push(user.id);
  }

  const where = filters.length ? ` WHERE ${filters.join(" AND ")}` : "";

  // Books with a downloaded PDF come first, then alphabetical order
  const orderBy = `
    CASE WHEN b.pdf_file IS NOT NULL AND b.pdf_file != '' THEN 0 ELSE 1 END,
    b.title COLLATE NOCASE
  `;

  const { total } = db.prepare(`SELECT COUNT(*) AS total FROM books b ${where}`).get(...params);
  const rows = db
    .prepare(`${BOOK_SELECT} ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);

  if (search) logHistory(req, "search", null, search);

  res.json({
    books: rows.map(toPublicBook),
    total,
    page,
    limit,
    pages: Math.ceil(total / limit)
  });
});

// Details
app.get("/api/books/:id", (req, res) => {
  const book = db.prepare(`${BOOK_SELECT} WHERE b.id = ?`).get(Number(req.params.id));
  if (!book) return res.status(404).json({ error: "Book not found." });

  logHistory(req, "view", book.id);

  const user = currentUser(req);
  let saved = false;
  let mine = null;

  if (user) {
    saved = !!findSaved.get(user.id, book.id);
    mine = db
      .prepare("SELECT id, rating, review_text FROM reviews WHERE user_id = ? AND book_id = ?")
      .get(user.id, book.id);
  }

  res.json({ ...toPublicBook(book), reviews: findReviews.all(book.id), saved, mine });
});

// Reading
app.get("/api/books/:id/read", (req, res) => {
  const book = db
    .prepare("SELECT id, title, author, domain FROM books WHERE id = ?")
    .get(Number(req.params.id));
  if (!book) return res.status(404).send("Book not found.");

  const link = freeLink(book);
  logHistory(req, "open_free", book.id, null, `${link.free_kind}: ${link.free_url}`);
  res.redirect(302, link.free_url);
});

// Viewing
app.get("/api/books/:id/view", (req, res) => {
  const book = db
    .prepare("SELECT id, title, pdf_url, pdf_file FROM books WHERE id = ?")
    .get(Number(req.params.id));
  if (!book) return res.status(404).send("Book not found.");

  const target = fulltext.viewTarget(book, PDF_DIR);
  if (!target) {
    return res.status(404).send("No free PDF is stored for this book. Use the Open Library link on the book page.");
  }

  logHistory(req, "open_pdf", book.id, null, target.type);

  if (target.type !== "file") return res.redirect(302, target.url);

  const fileName = String(book.title).replace(/[^A-Za-z0-9 ._-]+/g, "").trim().slice(0, 80) || "book";

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${fileName}.pdf"`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(target.path);
});

// Registration
app.post("/api/auth/register", async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const displayName = String(req.body.displayName || "").trim().slice(0, 50) || username;
  const password = String(req.body.password || "");

  if (!/^[a-z0-9_]{3,24}$/.test(username)) {
    return res.status(400).json({ error: "Username must be 3–24 letters, numbers or underscores." });
  }
  if (password.length < 10) {
    return res.status(400).json({ error: "Use a password with at least 10 characters." });
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return res.status(400).json({ error: "Password must contain letters and numbers." });
  }

  try {
    const hash = await bcrypt.hash(password, 12);
    const result = db
      .prepare("INSERT INTO users (username, display_name, password_hash) VALUES (?, ?, ?)")
      .run(username, displayName, hash);

    req.session.user = { id: Number(result.lastInsertRowid), username, displayName };
    logHistory(req, "register");
    res.status(201).json({ user: currentUser(req) });
  } catch (err) {
    if (String(err.message).includes("UNIQUE")) {
      return res.status(409).json({ error: "That username is already taken." });
    }
    res.status(500).json({ error: "Could not create account." });
  }
});

// Login
app.post("/api/auth/login", async (req, res) => {
  const username = String(req.body.username || "").trim().toLowerCase();
  const password = String(req.body.password || "");

  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: "Invalid username or password." });
  }

  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ error: "Could not start session." });

    req.session.user = { id: user.id, username: user.username, displayName: user.display_name };
    logHistory(req, "login");
    res.json({ user: currentUser(req) });
  });
});

// Logout
app.post("/api/auth/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("connect.sid");
    res.json({ ok: true });
  });
});

// Identity
app.get("/api/auth/me", (req, res) => {
  res.json({ user: currentUser(req) });
});

// Library
app.get("/api/library", requireAuth, (req, res) => {
  const rows = db
    .prepare(`${BOOK_SELECT} JOIN saved_books s ON s.book_id = b.id WHERE s.user_id = ? ORDER BY s.created_at DESC`)
    .all(currentUser(req).id);

  res.json(rows.map(toPublicBook));
});

// Saving
app.post("/api/library/:id", requireAuth, (req, res) => {
  const bookId = Number(req.params.id);
  const userId = currentUser(req).id;

  if (!findBook.get(bookId)) return res.status(404).json({ error: "Book not found." });

  const alreadySaved = !!findSaved.get(userId, bookId);

  if (alreadySaved) {
    db.prepare("DELETE FROM saved_books WHERE user_id = ? AND book_id = ?").run(userId, bookId);
  } else {
    db.prepare("INSERT INTO saved_books (user_id, book_id) VALUES (?, ?)").run(userId, bookId);
  }

  logHistory(req, alreadySaved ? "unsave" : "save", bookId);
  res.json({ saved: !alreadySaved });
});

// Reviews
app.get("/api/books/:id/reviews", (req, res) => {
  res.json(findReviews.all(Number(req.params.id)));
});

// Reviewing
app.post("/api/books/:id/reviews", requireAuth, (req, res) => {
  const bookId = Number(req.params.id);
  const rating = Number(req.body.rating);
  const text = String(req.body.text || "").trim().slice(0, 1500);

  if (!findBook.get(bookId)) {
    return res.status(404).json({ error: "Book not found." });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: "Rating must be from 1 to 5." });
  }
  if (text.length < 3) {
    return res.status(400).json({ error: "Please write a review of at least 3 characters." });
  }

  // One review per user per book, so a second submission updates the first
  db.prepare(`
    INSERT INTO reviews (user_id, book_id, rating, review_text)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, book_id) DO UPDATE SET
      rating = excluded.rating,
      review_text = excluded.review_text,
      updated_at = CURRENT_TIMESTAMP
  `).run(currentUser(req).id, bookId, rating, text);

  logHistory(req, "review", bookId, null, `rating=${rating}`);
  res.json({ ok: true });
});

// Deletion
app.delete("/api/books/:id/reviews/me", requireAuth, (req, res) => {
  const bookId = Number(req.params.id);

  db.prepare("DELETE FROM reviews WHERE user_id = ? AND book_id = ?").run(currentUser(req).id, bookId);
  logHistory(req, "delete_review", bookId);
  res.json({ ok: true });
});

// History
app.get("/api/history", requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT h.id, h.action, h.query, h.details, h.created_at, b.title AS book_title, b.id AS book_id
    FROM user_history h
    LEFT JOIN books b ON b.id = h.book_id
    WHERE h.user_id = ?
    ORDER BY h.created_at DESC, h.id DESC
    LIMIT 300
  `).all(currentUser(req).id);

  res.json(rows);
});

// Clearing
app.delete("/api/history", requireAuth, (req, res) => {
  db.prepare("DELETE FROM user_history WHERE user_id = ?").run(currentUser(req).id);
  res.json({ ok: true });
});

// Statistics
app.get("/api/admin/stats", (req, res) => {
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

  res.json({
    books: count("books"),
    users: count("users"),
    reviews: count("reviews")
  });
});

// Fallback
app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Startup
app.listen(PORT, "0.0.0.0", () => console.log(`BookHub running on port ${PORT}`));
