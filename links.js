
const FREE_BOOKS = [
  
  ["Deep Learning", "goodfellow", "https://www.deeplearningbook.org/"],
  ["Reinforcement Learning: An Introduction", "sutton", "http://incompleteideas.net/book/the-book-2nd.html"],
  ["Pattern Recognition and Machine Learning", "bishop", "https://www.microsoft.com/en-us/research/publication/pattern-recognition-machine-learning/"],
  ["The Hundred-Page Machine Learning Book", "burkov", "https://themlbook.com/"],
  ["An Introduction to Statistical Learning", "james", "https://www.statlearning.com/"],
  ["The Elements of Statistical Learning", "hastie", "https://hastie.su.domains/ElemStatLearn/"],
  ["Dive into Deep Learning", "zhang", "https://d2l.ai/"],
  ["Neural Networks and Deep Learning", "nielsen", "http://neuralnetworksanddeeplearning.com/"],
  ["Speech and Language Processing", "jurafsky", "https://web.stanford.edu/~jurafsky/slp3/"],
  ["Python for Data Analysis", "mckinney", "https://wesmckinney.com/book/"],
  ["Mining of Massive Datasets", "leskovec", "http://www.mmds.org/"],
  ["Introduction to Information Retrieval", "manning", "https://nlp.stanford.edu/IR-book/"],

  // Programming and languages
  ["Automate the Boring Stuff with Python", "sweigart", "https://automatetheboringstuff.com/"],
  ["Think Python", "downey", "https://greenteapress.com/wp/think-python-2e/"],
  ["Structure and Interpretation of Computer Programs", "abelson", "https://sourceacademy.org/sicpjs"],
  ["How to Design Programs", "felleisen", "https://htdp.org/"],
  ["Eloquent JavaScript", "haverbeke", "https://eloquentjavascript.net/"],
  ["You Don't Know JS Yet", "simpson", "https://github.com/getify/You-Dont-Know-JS"],
  ["The Rust Programming Language", "klabnik", "https://doc.rust-lang.org/book/"],
  ["Learn You a Haskell for Great Good", "lipovaca", "https://learnyouahaskell.com/"],
  ["Crafting Interpreters", "nystrom", "https://craftinginterpreters.com/"],

  // Algorithms, systems and engineering
  ["Algorithms", "erickson", "https://jeffe.cs.illinois.edu/teaching/algorithms/"],
  ["Open Data Structures", "morin", "https://opendatastructures.org/"],
  ["Operating Systems: Three Easy Pieces", "arpaci", "https://pages.cs.wisc.edu/~remzi/OSTEP/"],
  ["The Linux Command Line", "shotts", "https://linuxcommand.org/tlcl.php"],
  ["Pro Git", "chacon", "https://git-scm.com/book/en/v2"],
  ["Site Reliability Engineering", "beyer", "https://sre.google/books/"],
  ["Software Engineering at Google", "winters", "https://abseil.io/resources/swe-book"],
];

// ---------- Topic pages ----------
//No link
const FC = "https://freecomputerbooks.com/";

const FREE_TOPICS = {
  "Computer Science": FC + "compscCategory.html",
  "Algorithms": FC + "compscAlgorithmBooks.html",
  "Programming": FC + "langCategory.html",
  "Programming Languages": FC + "langCategory.html",
  "Web Development": FC + "webCategory.html",
  "Databases": FC + "dbCategory.html",
  "Artificial Intelligence": FC + "compscArtificialIntelligenceBooks.html",
  "AI & Machine Learning": FC + "compscMachineLearningBooks.html",
  "Data Science": FC + "dbDataScienceBooks.html",
  "Computer Networks": FC + "networkCategory.html",
  "Cybersecurity": FC + "networkCategory.html",
  "Operating Systems": FC + "unixCategory.html",
  "Software Engineering": FC + "softwareCategory.html",
  "Computer Architecture": FC + "eeCategory.html",
  "Electronics": FC + "eeCategory.html",
  "Robotics": FC + "eeCategory.html",
  "Mathematics for Computing": FC + "mathCategory.html",
  "Human-Computer Interaction": FC + "specialCategory.html",
  "Theory of Computing": FC + "compscCategory.html",
  "Computer Graphics": FC + "compscCategory.html",
  "Information Retrieval": FC + "compscCategory.html",
  "Distributed Systems": FC + "compscCategory.html",
  "Cloud Computing": FC + "compscCategory.html",
};



// Comparision help
function normText(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^(the|an|a) /, "");
}

// Return
function cleanIsbn(value) {
  const isbn = String(value || "").replace(/[\s-]/g, "");
  return /^(\d{9}[\dXx]|\d{13})$/.test(isbn) ? isbn.toUpperCase() : null;
}

function firstAuthor(authors) {
  const first = String(authors || "").split(/,|;| and /)[0].trim();
  return first === "Unknown author" ? "" : first;
}

function noQuotes(value) {
  return String(value || "")
    .replace(/["“”]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// link build


function freeLink(book) {
  const title = normText(book.title);
  const author = normText(book.author);

  const match = FREE_BOOKS.find(([knownTitle, surname]) => {
    const known = normText(knownTitle);
    const sameTitle = title === known || title.startsWith(known + " ");
    return sameTitle && author.includes(surname);
  });

  if (match) {
    return { free_url: match[2], free_kind: "book" };
  }

  return { free_url: FREE_TOPICS[book.domain] || FC, free_kind: "topic" };
}

// Open-lib link
function olLink(book) {
  const key = String(book.source_key || "");
  if (/^openlibrary:\/works\/OL\d+W$/.test(key)) {
    return { url: "https://openlibrary.org" + key.slice("openlibrary:".length), exact: true };
  }

  const isbn = cleanIsbn(book.isbn);
  if (isbn) {
    return { url: "https://openlibrary.org/isbn/" + isbn, exact: true };
  }

  const params = new URLSearchParams({ title: noQuotes(book.title) });
  const author = firstAuthor(book.author);
  if (author) params.set("author", author);

  return { url: "https://openlibrary.org/search?" + params, exact: false };
}

//Google search
function gbLink(book) {
  const author = firstAuthor(book.author);

  let query = `intitle:"${noQuotes(book.title)}"`;
  if (author) query += ` inauthor:"${noQuotes(author)}"`;

  return { url: "https://www.google.com/search?tbm=bks&q=" + encodeURIComponent(query), exact: false };
}

// All-links
function linksFor(book) {
  const ol = olLink(book);
  const gb = gbLink(book);

  return {
    book_url: ol.exact ? ol.url : null,
    ol_url: ol.url,
    ol_exact: ol.exact,
    gb_url: gb.url,
    gb_exact: gb.exact,
    ...freeLink(book),
  };
}

module.exports = { FC, FREE_BOOKS, FREE_TOPICS, freeLink, olLink, gbLink, linksFor, normText };