// Improved popup.js: tries built-in ai if available, otherwise uses an extractive summarizer.

const NUM_SENTENCES = 3;        // change this to show more/fewer sentences
const MAX_CHARS = 15000;       // limit how much page text we analyze (to keep it fast)

const STOPWORDS = new Set([
  "a","about","above","after","again","against","all","am","an","and","any","are","aren't","as","at",
  "be","because","been","before","being","below","between","both","but","by",
  "could","couldn't",
  "did","didn't","do","does","doesn't","doing","don't","down","during",
  "each",
  "few","for","from","further",
  "had","hadn't","has","hasn't","have","haven't","having","he","he'd","he'll","he's","her","here","here's","hers","herself","him","himself","his","how","how's",
  "i","i'd","i'll","i'm","i've","if","in","into","is","isn't","it","it's","its","itself",
  "let's",
  "me","more","most","mustn't","my","myself",
  "no","nor","not",
  "of","off","on","once","only","or","other","ought","our","ours","ourselves","out","over","own",
  "same","she","she'd","she'll","she's","should","shouldn't","so","some","such",
  "than","that","that's","the","their","theirs","them","themselves","then","there","there's","these","they","they'd","they'll","they're","they've","this","those","through","to","too",
  "under","until","up",
  "very",
  "was","wasn't","we","we'd","we'll","we're","we've","were","weren't","what","what's","when","when's","where","where's","which","while","who","who's","whom","why","why's","with","won't","would","wouldn't",
  "you","you'd","you'll","you're","you've","your","yours","yourself","yourselves"
]);

function tokenizeWords(text) {
  return text
    .toLowerCase()
    .replace(/[\r\n]+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w && !STOPWORDS.has(w));
}

function splitIntoSentences(text) {
  // crude but practical sentence split (keeps punctuation)
  const raw = text.match(/[^.!?]+[.!?]*/g) || [];
  return raw.map(s => s.trim()).filter(Boolean);
}

function buildWordFrequencies(words) {
  const freq = Object.create(null);
  for (const w of words) {
    freq[w] = (freq[w] || 0) + 1;
  }
  // normalize by max frequency
  const max = Math.max(...Object.values(freq), 1);
  for (const k of Object.keys(freq)) freq[k] = freq[k] / max;
  return freq;
}

function scoreSentences(sentences, wordFreq) {
  return sentences.map((s, i) => {
    const words = s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
    if (words.length === 0) return { idx: i, score: 0, text: s };
    let score = 0;
    for (const w of words) {
      if (wordFreq[w]) score += wordFreq[w];
    }
    // divide by length to avoid bias toward long sentences
    score = score / Math.sqrt(words.length);
    return { idx: i, score, text: s };
  });
}

function extractSummaryFromText(text, n = NUM_SENTENCES) {
  if (!text || text.trim().length === 0) return "No readable text found on this page.";

  // limit length to keep it snappy
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS);

  const sentences = splitIntoSentences(text);
  if (sentences.length <= n) return sentences.join(" ");

  const words = tokenizeWords(text);
  const wordFreq = buildWordFrequencies(words);
  const scored = scoreSentences(sentences, wordFreq);

  // pick top n sentences by score
  const top = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .sort((a, b) => a.idx - b.idx) // preserve original order
    .map(x => x.text.trim());

  return top.join(" ");
}

document.getElementById("summarizeBtn").addEventListener("click", async () => {
  const output = document.getElementById("output");
  output.innerText = "Summarizing... please wait ⏳";

  try {
    // Get active tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    // Get visible text from the page (best-effort)
    const [{ result: pageText }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        // try to prefer article text where possible
        const article = document.querySelector("article") || document.querySelector("main");
        const text = (article && article.innerText) ? article.innerText : document.body.innerText;
        return text;
      }
    });

    let summary;

    // Try built-in AI summarizer first (if available)
    if (typeof ai !== "undefined" && ai.summarizer) {
      try {
        const summarizer = await ai.summarizer.create();
        summary = await summarizer.summarize(pageText);
      } catch (e) {
        console.warn("ai.summarizer call failed, falling back to extractive method.", e);
        summary = extractSummaryFromText(pageText, NUM_SENTENCES);
      }
    } else {
      // Fallback: extractive summarizer (improved)
      summary = extractSummaryFromText(pageText, NUM_SENTENCES);
    }

    output.innerText = summary || "No summary could be generated.";
  } catch (error) {
    console.error(error);
    output.innerText = "Error: Could not summarize. AI not available or page restricted.";
  }
});
