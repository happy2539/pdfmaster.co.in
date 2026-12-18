/**
 * PDFMaster Homepage Tool Search Engine
 * -------------------------------------
 * Zero-dependency client-side search combining:
 *  1. Query normalization (concatenated pdf tokens, "2" -> "to", repeated chars, stop words)
 *  2. Multi-field weighted matching (title, aliases, intent phrases, semantic keywords, description)
 *  3. Optimal String Alignment (Damerau-Levenshtein) with QWERTY keyboard-proximity weighting
 *  4. Phonetic encoding (simplified Metaphone) & consonant-skeleton subsequence matching
 *  5. Directional intent disambiguation (e.g. "photo to pdf" vs "pdf to jpg", "lock" vs "unlock")
 */
(function (globalScope) {
  "use strict";

  const TOOL_PROFILES = [
    {
      href: "/pdf-redact",
      category: "security",
      categoryLabel: "Security & Optimize",
      title: "Redact PDF (Permanent)",
      badge: "New",
      desc: "Permanently erase sensitive text, IDs, emails, and regions from PDFs in your browser with offline PII auto-scan and metadata cleanup.",
      aliases: ["redact pdf", "pdf redactor", "blackout pdf", "censor pdf", "pii remover"],
      phrases: [
        "hide text",
        "hide sensitive",
        "black out",
        "black box",
        "erase text",
        "censor document",
        "remove personal info",
        "mask aadhaar",
        "mask pan",
        "hide ssn",
        "hide bank",
        "permanent erase",
        "wipe confidential",
        "remove sensitive",
      ],
      keywords: [
        "redact", "redaction", "blackout", "censor", "mask", "hide", "obscure",
        "cover", "blot", "sanitize", "sanitise", "pii", "confidential",
        "sensitive", "private", "privacy", "aadhaar", "aadhar", "pan", "ssn",
        "passport", "credit", "card", "phone", "email", "address", "name",
        "bank", "account", "wipe", "burn", "flatten", "erase",
      ],
    },
    {
      href: "/scan-pdf",
      category: "convert",
      categoryLabel: "Convert & Extract",
      title: "Scan PDF (Doc Scanner)",
      badge: "Live",
      desc: "Snap or upload photos, auto-detect & refine page edges, remove shadows, and create crisp scanned PDFs locally.",
      aliases: ["scan pdf", "doc scanner", "document scanner", "camera to pdf", "mobile scanner"],
      phrases: [
        "scan document",
        "scan paper",
        "take photo",
        "camera scan",
        "crop page",
        "edge detect",
        "remove shadow",
        "scan receipt",
        "scan notes",
        "handwritten notes",
        "whiteboard scan",
        "perspective fix",
      ],
      keywords: [
        "scan", "scanner", "camscanner", "adobe", "lens", "camera", "snap",
        "capture", "paper", "receipt", "notes", "whiteboard", "homework",
        "assignment", "edge", "crop", "perspective", "shadow", "grayscale",
        "binarize", "enhance",
      ],
    },
    {
      href: "/photo-to-pdf",
      category: "convert",
      categoryLabel: "Convert & Extract",
      title: "Photo to PDF Converter",
      badge: "Live",
      desc: "Combine multiple photos into a single PDF document. Ideal for photo albums, reports and portfolios.",
      aliases: ["photo to pdf", "image to pdf", "jpg to pdf", "jpeg to pdf", "png to pdf", "pic to pdf"],
      phrases: [
        "photo to pdf",
        "photos to pdf",
        "image to pdf",
        "images to pdf",
        "picture to pdf",
        "pictures to pdf",
        "jpg to pdf",
        "jpeg to pdf",
        "png to pdf",
        "webp to pdf",
        "heic to pdf",
        "img to pdf",
        "pic to pdf",
        "screenshot to pdf",
        "convert image",
        "make pdf from photo",
        "turn photo into pdf",
        "merge photo",
        "merge photos",
        "merge image",
        "merge images",
        "combine photo",
        "combine photos",
        "combine image",
        "combine images",
        "join photos",
      ],
      keywords: [
        "photo", "photos", "image", "images", "img", "picture", "pictures",
        "pic", "pics", "jpg", "jpeg", "png", "webp", "heic", "bmp", "gif",
        "screenshot", "gallery", "album", "camera", "convert",
      ],
    },
    {
      href: "/pdf-to-photo",
      category: "convert",
      categoryLabel: "Convert & Extract",
      title: "PDF to JPG Converter",
      badge: "Live",
      desc: "Transform PDF documents into high-quality JPG images with customisable quality settings.",
      aliases: ["pdf to jpg", "pdf to photo", "pdf to image", "pdf to png", "pdf to picture"],
      phrases: [
        "pdf to jpg",
        "pdf to jpeg",
        "pdf to png",
        "pdf to photo",
        "pdf to photos",
        "pdf to image",
        "pdf to images",
        "pdf to img",
        "pdf to pic",
        "pdf to picture",
        "pdf into image",
        "pdf into images",
        "pdf into photo",
        "pdf into jpg",
        "turn pdf into",
        "convert pdf into",
        "convert pdf to image",
        "save pdf as image",
        "export pages as jpg",
        "render pdf pages",
      ],
      keywords: [
        "jpg", "jpeg", "png", "webp", "image", "images", "photo", "photos",
        "picture", "pic", "export", "render", "rasterize", "screenshot",
        "thumbnail", "snapshot", "convert", "quality", "dpi",
      ],
    },
    {
      href: "/merge-pdf",
      category: "organize",
      categoryLabel: "Organize PDF",
      title: "PDF Compiler",
      badge: "Live",
      desc: "Merge multiple PDF files—including password-protected PDFs unlocked locally—into one document with full quality.",
      aliases: ["merge pdf", "combine pdf", "join pdf", "pdf merger", "pdf combiner", "pdf joiner"],
      phrases: [
        "merge pdf",
        "combine pdf",
        "join pdf",
        "merge locked pdf",
        "merge password protected pdf",
        "combine encrypted pdf",
        "put together",
        "multiple pdfs into one",
        "two pdfs into one",
        "stitch pdf",
        "bind pdf",
        "append pdf",
        "concat pdf",
        "unite pdf",
      ],
      keywords: [
        "merge", "merger", "combine", "combiner", "join", "joiner", "compile",
        "compiler", "stitch", "append", "concat", "concatenate", "attach",
        "bind", "bundle", "unite", "link", "club", "together", "one",
        "password-protected", "locked",
      ],
    },
    {
      href: "/pdf-metadata",
      category: "security",
      categoryLabel: "Security & Optimize",
      title: "PDF Metadata Viewer & Remover",
      badge: "Live",
      desc: "Strip and view all hidden metadata from PDF files to protect your privacy before sharing documents publicly.",
      aliases: ["metadata remover", "pdf metadata", "exif remover", "properties viewer", "strip metadata"],
      phrases: [
        "remove metadata",
        "view metadata",
        "edit metadata",
        "hidden info",
        "hidden details",
        "remove author",
        "change author",
        "document properties",
        "strip exif",
        "clean properties",
        "producer tag",
        "creator info",
      ],
      keywords: [
        "metadata", "meta", "exif", "xmp", "properties", "author", "creator",
        "producer", "subject", "keywords", "title", "timestamp", "creation",
        "hidden", "strip", "scrub", "clean", "inspect", "viewer",
      ],
    },
    {
      href: "/split-pdf",
      category: "organize",
      categoryLabel: "Organize PDF",
      title: "Split PDF",
      badge: "Live",
      desc: "Split large PDF files into smaller documents. Extract specific pages or custom page ranges with ease.",
      aliases: ["split pdf", "pdf splitter", "cut pdf", "separate pdf", "extract pages"],
      phrases: [
        "split pdf",
        "cut pdf",
        "divide pdf",
        "separate pages",
        "break pdf",
        "extract page",
        "extract pages",
        "page range",
        "one page per file",
        "burst pdf",
        "slice pdf",
      ],
      keywords: [
        "split", "splitter", "cut", "divide", "separate", "break", "slice",
        "burst", "chop", "extract", "range", "ranges", "parts", "individual",
      ],
    },
    {
      href: "/pdf-reorder",
      category: "organize",
      categoryLabel: "Organize PDF",
      title: "PDF Reorder",
      badge: "Live",
      desc: "Rearrange PDF pages in any order you need. Simple drag-and-drop interface for easy organisation.",
      aliases: ["reorder pdf", "rearrange pdf", "organize pdf", "sort pdf pages", "swap pages"],
      phrases: [
        "change page order",
        "rearrange pages",
        "reorder pages",
        "move page",
        "swap pages",
        "reverse pages",
        "sort pages",
        "shuffle pages",
        "drag and drop pages",
      ],
      keywords: [
        "reorder", "rearrange", "organize", "organise", "arrange", "sort",
        "swap", "move", "shuffle", "reverse", "sequence", "order", "drag",
      ],
    },
    {
      href: "/delete-pdf-pages",
      category: "organize",
      categoryLabel: "Organize PDF",
      title: "Delete PDF Pages",
      badge: "Live",
      desc: "Remove unwanted pages, blank sheets, or page ranges with visual previews, low-RAM streaming, and instant local export.",
      aliases: ["delete pages", "remove pdf pages", "page remover", "trim pdf"],
      phrases: [
        "delete page",
        "delete pages",
        "remove page",
        "remove pages",
        "erase page",
        "drop page",
        "cut page",
        "remove blank page",
        "delete blank page",
        "unwanted pages",
        "trim pdf",
      ],
      keywords: [
        "delete", "remove", "erase", "drop", "discard", "trim", "trash",
        "clear", "strip", "unwanted",
      ],
    },
    {
      href: "/rotate-pdf",
      category: "organize",
      categoryLabel: "Organize PDF",
      title: "Rotate PDF Pages",
      badge: "Live",
      desc: "Permanently rotate individual pages, specific ranges, or entire documents 90°, 180°, or 270° with low-RAM streaming.",
      aliases: ["rotate pdf", "flip pdf", "turn pdf pages", "fix orientation"],
      phrases: [
        "rotate page",
        "upside down",
        "sideways pdf",
        "fix orientation",
        "turn 90",
        "turn 180",
        "clockwise",
        "counterclockwise",
        "portrait to landscape",
        "landscape to portrait",
      ],
      keywords: [
        "rotate", "rotation", "turn", "flip", "tilt", "spin", "orientation",
        "sideways", "upside", "landscape", "portrait", "clockwise", "90",
        "180", "270", "degree", "angle",
      ],
    },
    {
      href: "/compress-pdf",
      category: "security",
      categoryLabel: "Security & Optimize",
      title: "Compress PDF",
      badge: "Live",
      desc: "Reduce PDF file size up to 90% with low-RAM streaming, live quality comparison, and target size limits (100KB–200KB).",
      aliases: ["compress pdf", "pdf compressor", "reduce pdf size", "shrink pdf", "pdf optimizer"],
      phrases: [
        "reduce size",
        "reduce file size",
        "reduce mb",
        "make smaller",
        "make lighter",
        "smaller pdf",
        "shrink pdf",
        "compress file",
        "under 100kb",
        "under 200kb",
        "under 1mb",
        "kb limit",
        "mb to kb",
        "too large",
        "too big",
        "email size",
      ],
      keywords: [
        "compress", "compressor", "compression", "reduce", "shrink", "smaller",
        "minimize", "minimise", "compact", "optimize", "optimise", "lightweight",
        "size", "kb", "mb", "100kb", "200kb", "500kb", "1mb", "slim", "squeeze",
      ],
    },
    {
      href: "/page-number-pdf",
      category: "edit",
      categoryLabel: "Edit & View",
      title: "Page Number PDF",
      badge: "Live",
      desc: "Add custom page numbers, headers, and footers with duplex facing pages, cover page exclusions, and low-RAM streaming.",
      aliases: ["page numbers", "add page numbers", "number pdf pages", "bates numbering"],
      phrases: [
        "page number",
        "page numbers",
        "add numbers",
        "number pages",
        "header and footer",
        "add footer",
        "add header",
        "bates number",
        "page count",
        "duplex pages",
      ],
      keywords: [
        "number", "numbers", "numbering", "paginate", "pagination", "footer",
        "header", "bates", "index", "count", "duplex", "folio",
      ],
    },
    {
      href: "/insert-blank-page-pdf",
      category: "organize",
      categoryLabel: "Organize PDF",
      title: "Insert Blank Page into PDF",
      badge: "Live",
      desc: "Add blank sheets, lined notes pages, or spacer leaves anywhere in your PDF with visual placement and zero uploads.",
      aliases: ["insert blank page", "add blank page", "empty page pdf", "add white page"],
      phrases: [
        "blank page",
        "empty page",
        "white page",
        "add page",
        "insert page",
        "notes page",
        "lined page",
        "spacer page",
        "add space",
      ],
      keywords: [
        "blank", "empty", "white", "insert", "add", "spacer", "sheet",
        "lined", "notes", "separator", "gap",
      ],
    },
    {
      href: "/protect-pdf",
      category: "security",
      categoryLabel: "Security & Optimize",
      title: "Protect PDF (PDF Locker)",
      badge: "Live",
      desc: "Lock and encrypt your PDF files with strong AES-256 passwords and restrict printing, copying, or modifying.",
      aliases: ["protect pdf", "lock pdf", "encrypt pdf", "password protect pdf", "pdf locker"],
      phrases: [
        "add password",
        "set password",
        "put password",
        "password protect",
        "lock pdf",
        "encrypt pdf",
        "secure pdf",
        "prevent printing",
        "prevent copying",
        "read only pdf",
        "aes 256",
      ],
      keywords: [
        "protect", "lock", "locker", "encrypt", "encryption", "password",
        "passcode", "pin", "aes", "secure", "restrict", "permission",
        "permissions", "private",
      ],
    },
    {
      href: "/unlock-pdf",
      category: "security",
      categoryLabel: "Security & Optimize",
      title: "Unlock PDF (Password Remover)",
      badge: "Live",
      desc: "Permanently remove passwords, encryption, and printing/copying restrictions from your PDF files with instant in-browser speed.",
      aliases: ["unlock pdf", "remove pdf password", "decrypt pdf", "pdf unlocker", "unprotect pdf"],
      phrases: [
        "remove password",
        "delete password",
        "clear password",
        "unlock pdf",
        "decrypt pdf",
        "open locked",
        "unprotect pdf",
        "remove restriction",
        "enable printing",
        "enable copying",
        "cant print",
        "cant copy",
        "bypass owner password",
      ],
      keywords: [
        "unlock", "unlocker", "decrypt", "unprotect", "password", "passcode",
        "restriction", "restrictions", "open", "locked", "crack", "remove",
      ],
    },
    {
      href: "/extract-photos-from-pdf",
      category: "convert",
      categoryLabel: "Convert & Extract",
      title: "Extract Photos from PDF",
      badge: "Live",
      desc: "Extract embedded JPG and PNG photos in original resolution without quality loss. Includes duplicate grouping and batch ZIP export.",
      aliases: ["extract images from pdf", "extract photos", "pdf image extractor", "get images from pdf"],
      phrases: [
        "extract photo",
        "extract photos",
        "extract image",
        "extract images",
        "images inside pdf",
        "photos inside pdf",
        "embedded images",
        "pull images",
        "save pictures from pdf",
        "download images from pdf",
      ],
      keywords: [
        "extract", "extractor", "pull", "rip", "grab", "embedded", "photos",
        "images", "pictures", "jpg", "png", "zip", "original", "resolution",
      ],
    },
    {
      href: "/ocr-pdf",
      category: "convert",
      categoryLabel: "Convert & Extract",
      title: "OCR PDF (Searchable Text)",
      badge: "Live",
      desc: "Convert scanned PDFs and images to searchable, selectable text. Generate sandwich PDFs and export TXT with 100% privacy.",
      aliases: ["ocr pdf", "pdf to text", "image to text", "searchable pdf", "text recognition"],
      phrases: [
        "extract text",
        "copy text",
        "read scanned",
        "image to text",
        "pdf to text",
        "pdf to txt",
        "make searchable",
        "selectable text",
        "recognize text",
        "scanned to text",
        "sandwich pdf",
      ],
      keywords: [
        "ocr", "text", "txt", "tesseract", "searchable", "selectable", "copyable",
        "recognize", "recognition", "read", "scan", "scanned", "extract",
        "convert",
      ],
    },
    {
      href: "/sign-pdf",
      category: "edit",
      categoryLabel: "Edit & View",
      title: "eSign PDF",
      badge: "Live",
      desc: "eSign PDF documents online in 3 seconds for free. Draw, type, or upload signature photos with automatic paper background removal. 100% private.",
      aliases: ["sign pdf", "esign pdf", "e-sign pdf", "pdf signature", "digital signature"],
      phrases: [
        "sign pdf",
        "sign document",
        "add signature",
        "draw signature",
        "put signature",
        "put sign",
        "electronic signature",
        "digital signature",
        "upload signature",
        "sign contract",
        "add initials",
      ],
      keywords: [
        "sign", "esign", "signature", "autograph", "initials", "initial",
        "contract", "agreement", "form", "stamp", "draw", "handwriting",
      ],
    },
    {
      href: "/pdf-editor",
      category: "edit",
      categoryLabel: "Edit & View",
      title: "PDF Editor",
      badge: "Live",
      desc: "Add text, shapes, highlights, images, and signatures to your PDF. Edit privately without uploads.",
      aliases: ["edit pdf", "pdf editor", "annotate pdf", "pdf annotator", "write on pdf"],
      phrases: [
        "edit pdf",
        "write on pdf",
        "type on pdf",
        "add text",
        "highlight pdf",
        "draw on pdf",
        "fill form",
        "annotate pdf",
        "add shapes",
        "add image to pdf",
        "modify pdf",
      ],
      keywords: [
        "edit", "editor", "modify", "write", "type", "text", "annotate",
        "annotation", "highlight", "highlighter", "draw", "pen", "brush",
        "shapes", "arrow", "box", "circle", "fill", "form", "markup",
      ],
    },
    {
      href: "/watermark-pdf-add",
      category: "edit",
      categoryLabel: "Edit & View",
      title: "Watermark PDF",
      badge: "Live",
      desc: "Add text or image watermarks to PDF files. Custom position, diagonal or tiled pattern, Hindi & Arabic text support.",
      aliases: ["watermark pdf", "add watermark", "stamp pdf", "pdf stamper"],
      phrases: [
        "add watermark",
        "put watermark",
        "text watermark",
        "image watermark",
        "logo watermark",
        "confidential stamp",
        "draft stamp",
        "copyright stamp",
        "diagonal watermark",
        "tiled watermark",
      ],
      keywords: [
        "watermark", "stamp", "logo", "brand", "branding", "copyright",
        "confidential", "draft", "diagonal", "tiled", "overlay", "opacity",
        "hindi", "arabic",
      ],
    },
    {
      href: "/compare-pdf",
      category: "edit",
      categoryLabel: "Edit & View",
      title: "Compare PDF",
      badge: "Live",
      desc: "Compare two PDF files side by side with synchronized scrolling, visual pixel diff overlay, text change detection, and audit reports.",
      aliases: ["compare pdf", "diff pdf", "pdf comparison", "check pdf differences"],
      phrases: [
        "compare two pdf",
        "compare files",
        "find differences",
        "spot differences",
        "check changes",
        "side by side",
        "pixel diff",
        "text diff",
        "what changed",
        "two versions",
        "redline pdf",
      ],
      keywords: [
        "compare", "comparison", "diff", "difference", "differences", "changes",
        "changed", "audit", "redline", "overlay", "match", "versus", "vs",
      ],
    },
  ];

  // Glued multi-word patterns commonly typed without spaces
  const GLUED_REPLACEMENTS = [
    [/phototopdf/g, "photo to pdf"],
    [/imagetopdf/g, "image to pdf"],
    [/jpgtopdf/g, "jpg to pdf"],
    [/jpegtopdf/g, "jpeg to pdf"],
    [/pngtopdf/g, "png to pdf"],
    [/pictopdf/g, "pic to pdf"],
    [/imgtopdf/g, "img to pdf"],
    [/pdftophoto/g, "pdf to photo"],
    [/pdftoimage/g, "pdf to image"],
    [/pdftojpg/g, "pdf to jpg"],
    [/pdftopng/g, "pdf to png"],
    [/pdftotext/g, "pdf to text"],
    [/imagetotext/g, "image to text"],
    [/pagenumber/g, "page number"],
    [/blankpage/g, "blank page"],
    [/deletepage/g, "delete page"],
    [/removepage/g, "remove page"],
    [/removepassword/g, "remove password"],
    [/addpassword/g, "add password"],
    [/blackout/g, "black out"],
    [/water\s+mark/g, "watermark"],
    [/\be\s+sign\b/g, "esign"],
    [/\be\s+signature\b/g, "electronic signature"],
    [/esign/g, "esign"],
  ];

  const STOP_WORDS = new Set([
    "how", "to", "do", "i", "can", "we", "you", "please", "pls", "want",
    "need", "help", "me", "my", "the", "a", "an", "this", "that", "it",
    "is", "are", "was", "with", "for", "of", "on", "in", "into", "from",
    "and", "or", "by", "at", "as", "file", "files", "document", "documents",
    "doc", "docs", "tool", "tools", "app", "online", "free", "best", "way",
    "using", "without", "pdf", "pdfs",
  ]);

  // QWERTY neighbor groups for low-penalty adjacent-key typos
  const QWERTY_NEIGHBORS = {
    q: "wa", w: "qeas", e: "wrsd", r: "etdf", t: "ryfg", y: "tugh",
    u: "yihj", i: "uojk", o: "ipkl", p: "ol",
    a: "qwsz", s: "awedxz", d: "serfcx", f: "drtgvc", g: "ftyhbv",
    h: "gyujnb", j: "huikmn", k: "jiolm", l: "kop",
    z: "asx", x: "zsdc", c: "xdfv", v: "cfgb", b: "vghn", n: "bhjm", m: "njk",
  };

  const UNSUPPORTED_FORMATS = ["word", "docx", "excel", "xlsx", "csv", "ppt", "pptx", "powerpoint", "epub", "html"];

  const IRREGULAR_MISSPELLINGS = {
    empity: "empty",
    aditor: "editor",
    signachar: "signature",
    sinature: "signature",
    camscaner: "camscanner",
    passwrd: "password",
    pswd: "password",
    pwd: "password",
    ekstract: "extract",
    rmove: "remove",
    remve: "remove",
    matedata: "metadata",
    compier: "compiler",
    kombine: "combine",
    osr: "ocr",
    sgn: "sign",
    nmbr: "number",
    pg: "page",
  };

  function normalizeText(raw) {
    if (!raw) return "";
    let s = String(raw)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    // Expand "2" used as "to" between alphabetic parts (e.g. jpg2pdf, pdf2png)
    s = s.replace(/([a-z])2([a-z])/g, "$1 to $2");
    s = s.replace(/[^a-z0-9]+/g, " ").trim();

    // Collapse 3+ repeated characters (e.g. compreeeess -> compress, meeeerge -> merge)
    s = s.replace(/([a-z])\1{2,}/g, "$1$1");

    // Split common glued compounds
    for (const [regex, rep] of GLUED_REPLACEMENTS) {
      s = s.replace(regex, rep);
    }

    // Split remaining glued "pdf<word>" or "<word>pdf" (length >= 6)
    s = s
      .split(/\s+/)
      .map((tok) => {
        if (tok.length >= 6 && tok.startsWith("pdf")) return `pdf ${tok.slice(3)}`;
        if (tok.length >= 6 && tok.endsWith("pdf")) return `${tok.slice(0, -3)} pdf`;
        return tok;
      })
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    return s;
  }

  function tokenize(str) {
    return str ? str.split(" ").filter(Boolean) : [];
  }

  function extractIntentTokens(normalized) {
    const all = tokenize(normalized);
    const meaningful = all.filter((t) => !STOP_WORDS.has(t));
    if (meaningful.length > 0) return meaningful;
    // Fallback if query was only stop words like "pdf" or "document"
    return all.filter((t) => t.length >= 2);
  }

  /**
   * Simplified phonetic key tailored to English/global spelling variants
   * (e.g., "kompres" -> "kmprs", "foto" -> "ft", "signiture" -> "sntr").
   */
  function phoneticKey(word) {
    if (!word) return "";
    let w = word.toLowerCase().replace(/[^a-z]/g, "");
    if (!w) return "";

    if (w.startsWith("kn") || w.startsWith("gn") || w.startsWith("pn")) w = w.slice(1);
    else if (w.startsWith("wr")) w = w.slice(1);
    else if (w.startsWith("ps")) w = w.slice(1);
    else if (w.startsWith("wh")) w = "w" + w.slice(2);
    else if (w.startsWith("x")) w = "eks" + w.slice(1);

    w = w
      .replace(/ph/g, "f")
      .replace(/qu/g, "kw")
      .replace(/ck/g, "k")
      .replace(/sch/g, "sk")
      .replace(/tion|sion/g, "sn")
      .replace(/sh/g, "s")
      .replace(/ch/g, "c")
      .replace(/th/g, "t")
      .replace(/dg(?=[eiy])/g, "j")
      .replace(/c(?=[eiy])/g, "s")
      .replace(/c/g, "k")
      .replace(/g(?=[eiy])/g, "j")
      .replace(/(?!^)gh/g, "")
      .replace(/x/g, "ks")
      .replace(/z/g, "s")
      .replace(/q/g, "k");

    // Collapse adjacent identical letters
    w = w.replace(/(.)\1+/g, "$1");
    if (w.length <= 1) return w;

    // Preserve first letter, strip interior vowels, collapse again
    const first = w[0];
    const rest = w.slice(1).replace(/[aeiouy]/g, "");
    return (first + rest).replace(/(.)\1+/g, "$1");
  }

  function isAdjacentKey(a, b) {
    return Boolean(QWERTY_NEIGHBORS[a] && QWERTY_NEIGHBORS[a].includes(b));
  }

  /**
   * Weighted Optimal String Alignment (Damerau-Levenshtein):
   * - Adjacent swap (e.g. "mereg" <-> "merge"): cost 0.85
   * - Adjacent QWERTY key substitution (e.g. "unlick" <-> "unlock"): cost 0.65
   * - Standard sub/ins/del: cost 1.0
   */
  function weightedDamerau(a, b) {
    const la = a.length;
    const lb = b.length;
    if (!la) return lb;
    if (!lb) return la;

    const dp = Array.from({ length: la + 1 }, () => new Float64Array(lb + 1));
    for (let i = 0; i <= la; i++) dp[i][0] = i;
    for (let j = 0; j <= lb; j++) dp[0][j] = j;

    for (let i = 1; i <= la; i++) {
      for (let j = 1; j <= lb; j++) {
        const ca = a[i - 1];
        const cb = b[j - 1];
        const subCost = ca === cb ? 0 : isAdjacentKey(ca, cb) ? 0.65 : 1.0;

        let best = Math.min(
          dp[i - 1][j] + 1.0,
          dp[i][j - 1] + 1.0,
          dp[i - 1][j - 1] + subCost,
        );

        if (i > 1 && j > 1 && ca === b[j - 2] && a[i - 2] === cb) {
          best = Math.min(best, dp[i - 2][j - 2] + 0.85);
        }
        dp[i][j] = best;
      }
    }
    return dp[la][lb];
  }

  /**
   * Ordered subsequence check for vowel-omitted consonant skeletons ("cmprs" in "compress").
   * Rejects skipping unique interior consonants (e.g. "bank" will NOT match "blank").
   */
  function isConsonantSubseq(abbr, target) {
    if (abbr.length < 3 || abbr.length >= target.length) return false;
    if (abbr[0] !== target[0]) return false;
    const vowels = "aeiouy";
    let i = 0;
    for (let j = 0; j < target.length; j++) {
      if (i < abbr.length && abbr[i] === target[j]) {
        i++;
      } else {
        const ch = target[j];
        const isVowel = vowels.includes(ch);
        const isRepeat = j > 0 && target[j] === target[j - 1];
        if (!isVowel && !isRepeat) return false;
      }
    }
    return i === abbr.length;
  }

  /**
   * Scores similarity between a single query token and a target token in [0, 1].
   */
  function scoreTokenPair(rawQt, tt) {
    if (!rawQt || !tt) return { sim: 0, kind: null };
    const qt = IRREGULAR_MISSPELLINGS[rawQt] || rawQt;
    const viaIrregular = qt !== rawQt;
    if (qt === tt) return { sim: 1.0, kind: viaIrregular ? "typo" : "exact" };

    // Prefix matching
    if (qt.length >= 2 && tt.startsWith(qt)) {
      const ratio = qt.length / tt.length;
      return { sim: 0.86 + 0.12 * ratio, kind: viaIrregular ? "typo" : "prefix" };
    }
    if (tt.length >= 3 && qt.startsWith(tt) && qt.length - tt.length <= 3) {
      return { sim: 0.84, kind: viaIrregular ? "typo" : "prefix" };
    }

    // Consonant-skeleton abbreviation (e.g. "cmprs" -> "compress", "mrg" -> "merge")
    if (isConsonantSubseq(qt, tt)) {
      const coverage = qt.length / tt.length;
      if (coverage >= 0.42) {
        return { sim: 0.78 + 0.1 * coverage, kind: "typo" };
      }
    }

    // Phonetic match (e.g. "kompres" -> "compress", "foto" -> "photo")
    if (qt.length >= 3 && tt.length >= 3) {
      const pq = phoneticKey(qt);
      const pt = phoneticKey(tt);
      if (pq.length >= 2 && pq === pt && Math.abs(qt.length - tt.length) <= 3) {
        return { sim: 0.85, kind: "typo" };
      }
    }

    // Edit distance
    const maxLen = Math.max(qt.length, tt.length);
    const minLen = Math.min(qt.length, tt.length);
    if (minLen < 3 || Math.abs(qt.length - tt.length) > 3) {
      return { sim: 0, kind: null };
    }

    const maxAllowed =
      minLen <= 3 ? 0.9 :
      minLen === 4 ? 1.0 :
      minLen <= 6 ? 1.5 :
      minLen <= 8 ? 2.0 : 2.5;

    const dist = weightedDamerau(qt, tt);
    if (dist > maxAllowed) return { sim: 0, kind: null };

    const normSim = Math.max(0, 1 - dist / maxLen);
    return { sim: normSim * 0.9, kind: "typo" };
  }

  // Build precomputed search index for fast zero-lag typing
  const INDEX = TOOL_PROFILES.map((tool, originalIndex) => {
    const titleNorm = normalizeText(tool.title);
    const aliasesNorm = tool.aliases.map(normalizeText);
    const phrasesNorm = tool.phrases.map(normalizeText);
    const descNorm = normalizeText(tool.desc);

    const tokenBuckets = [
      { field: "title", weight: 1.0, tokens: Array.from(new Set(tokenize(titleNorm))) },
      { field: "alias", weight: 0.96, tokens: Array.from(new Set(aliasesNorm.flatMap(tokenize))) },
      { field: "keyword", weight: 0.9, tokens: Array.from(new Set(tool.keywords.map(normalizeText).flatMap(tokenize))) },
      { field: "desc", weight: 0.65, tokens: Array.from(new Set(tokenize(descNorm))) },
    ];

    return {
      ...tool,
      originalIndex,
      titleNorm,
      aliasesNorm,
      phrasesNorm,
      descNorm,
      tokenBuckets,
    };
  });

  /**
   * Directional disambiguation boost/penalty for look-alike inverse pairs.
   */
  function directionAdjustment(normQuery, toolHref) {
    const toPdfSignal = /\b(photo|photos|image|images|img|pic|picture|pictures|jpg|jpeg|png|webp|heic|screenshot)\s+(?:to|into)\s+pdf\b/.test(normQuery);
    const pdfToImgSignal =
      /\bpdf\s+(?:to|into|as)\s+(photo|photos|image|images|img|pic|picture|pictures|jpg|jpeg|png|webp)\b/.test(normQuery) ||
      /\b(?:turn|convert|export|save)\s+pdf\b.*\b(photo|photos|image|images|img|pic|picture|pictures|jpg|jpeg|png|webp)\b/.test(normQuery);

    if (toPdfSignal) {
      if (toolHref === "/photo-to-pdf") return 75;
      if (toolHref === "/pdf-to-photo") return -55;
    }
    if (pdfToImgSignal) {
      if (toolHref === "/pdf-to-photo") return 75;
      if (toolHref === "/photo-to-pdf") return -55;
      if (toolHref === "/rotate-pdf") return -60;
    }

    const unlockIntent = /\b(remove|delete|clear|strip|bypass|unlock|decrypt|unprotect|open)\b.*\b(password|lock|restriction|encrypt|encrypted)\b|\b(unlock|decrypt|unprotect)\b/.test(normQuery);
    const lockIntent = /\b(add|set|put|create|lock|encrypt|protect|restrict|prevent)\b.*\b(password|lock|pdf|printing|copying)\b|\b(lock|protect|encrypt)\b/.test(normQuery);

    if (unlockIntent && !lockIntent) {
      if (toolHref === "/unlock-pdf") return 70;
      if (toolHref === "/protect-pdf") return -45;
    } else if (lockIntent && !unlockIntent) {
      if (toolHref === "/protect-pdf") return 70;
      if (toolHref === "/unlock-pdf") return -45;
    }

    return 0;
  }

  function scoreTool(entry, rawQuery, normQuery, intentTokens) {
    let score = 0;
    let bestReason = null;

    // 1. Exact title or alias match
    if (entry.titleNorm === normQuery || (intentTokens.length >= 2 && entry.titleNorm.includes(normQuery))) {
      const exactBoost = entry.titleNorm === normQuery ? 140 : 105;
      score += exactBoost;
      bestReason = { type: "exact", label: "Exact match" };
    } else {
      for (const al of entry.aliasesNorm) {
        if (al === normQuery || (intentTokens.length >= 2 && (al.includes(normQuery) || normQuery.includes(al)))) {
          score += al === normQuery ? 130 : 95;
          bestReason = { type: "alias", label: `Alias: ${al}` };
          break;
        }
      }
    }

    // 2. Semantic intent phrase match
    for (const ph of entry.phrasesNorm) {
      if (normQuery.includes(ph) || (intentTokens.length >= 2 && ph.includes(normQuery))) {
        score += 85;
        if (!bestReason) bestReason = { type: "meaning", label: `Meaning: "${ph}"` };
        break;
      }
    }

    // 3. Token-by-token fuzzy/phonetic/semantic scoring
    let matchedTokenCount = 0;
    const corrections = new Map();

    for (const qt of intentTokens) {
      let bestTokScore = 0;
      let bestMatchInfo = null;

      for (const bucket of entry.tokenBuckets) {
        for (const tt of bucket.tokens) {
          const { sim, kind } = scoreTokenPair(qt, tt);
          if (sim <= 0) continue;
          const weighted = sim * bucket.weight * 55;
          if (weighted > bestTokScore) {
            bestTokScore = weighted;
            bestMatchInfo = { kind, field: bucket.field, qt, tt, sim };
          }
        }
      }

      if (bestTokScore >= 24) {
        score += bestTokScore;
        matchedTokenCount++;

        if (bestMatchInfo.kind === "typo" && bestMatchInfo.qt !== bestMatchInfo.tt) {
          corrections.set(bestMatchInfo.qt, bestMatchInfo.tt);
        }
        if (!bestReason) {
          if (bestMatchInfo.kind === "typo") {
            bestReason = { type: "typo", label: `Showing results for ${bestMatchInfo.tt}` };
          } else if (bestMatchInfo.field === "alias" || bestMatchInfo.field === "keyword") {
            bestReason = { type: "meaning", label: `Keyword: ${bestMatchInfo.tt}` };
          } else {
            bestReason = { type: "exact", label: `Matched: ${bestMatchInfo.tt}` };
          }
        }
      }
    }

    // Multi-token coverage bonus: strongly reward tools matching ALL intent words
    if (intentTokens.length > 1) {
      const coverage = matchedTokenCount / intentTokens.length;
      if (coverage === 1) score += 45;
      else if (coverage >= 0.5) score += 16 * coverage;
      else if (matchedTokenCount === 0 && score < 50) score = 0;
    }

    // 4. Directional disambiguation (e.g. photo->pdf vs pdf->jpg, lock vs unlock)
    score += directionAdjustment(normQuery, entry.href);

    return {
      entry,
      score: Math.round(score * 10) / 10,
      matchedTokenCount,
      corrections,
      reason: bestReason,
    };
  }

  function searchTools(rawQuery, categoryFilter) {
    const cat = categoryFilter && categoryFilter !== "all" ? categoryFilter : null;
    const normQuery = normalizeText(rawQuery);

    if (!normQuery) {
      const list = INDEX.filter((t) => !cat || t.category === cat).map((entry) => ({
        entry,
        score: 100 - entry.originalIndex,
        reason: null,
      }));
      return { query: "", normQuery: "", results: list, unsupportedHint: null };
    }

    const intentTokens = extractIntentTokens(normQuery);
    const unsupportedMatch = intentTokens.find((t) => UNSUPPORTED_FORMATS.includes(t));

    // If user specifically asks to convert to/from an unsupported format (e.g. "convert pdf to excel"),
    // return an honest empty result with unsupportedHint rather than unrelated tools.
    if (unsupportedMatch) {
      const genericConvertWords = new Set(["convert", "converter", "turn", "export", "save", "change", "make"]);
      const remaining = intentTokens.filter(
        (t) => t !== unsupportedMatch && !genericConvertWords.has(t),
      );
      if (remaining.length === 0) {
        return {
          query: rawQuery.trim(),
          normQuery,
          results: [],
          unsupportedHint: unsupportedMatch,
        };
      }
    }

    // Minimum threshold prevents unrelated weak noise from polluting results
    const minScore = intentTokens.length <= 1 ? 32 : 36;

    const scored = [];
    for (const entry of INDEX) {
      if (cat && entry.category !== cat) continue;
      const res = scoreTool(entry, rawQuery, normQuery, intentTokens);
      if (res.score >= minScore) {
        scored.push(res);
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.entry.originalIndex - b.entry.originalIndex;
    });

    // Trim trailing weak outliers if a clear winner exists
    let results = scored;
    if (scored.length > 1 && scored[0].score >= 85) {
      const factor = scored[0].score >= 130 ? 0.45 : 0.34;
      const cutoff = Math.max(minScore, scored[0].score * factor);
      results = scored.filter((r) => r.score >= cutoff);
    }

    let correctedQuery = null;
    if (results.length > 0 && results[0].corrections && results[0].corrections.size > 0) {
      const candidate = tokenize(normQuery)
        .map((tok) => results[0].corrections.get(tok) || tok)
        .join(" ");
      if (candidate && candidate !== normQuery) {
        correctedQuery = candidate;
      }
    }

    return {
      query: rawQuery.trim(),
      normQuery,
      correctedQuery,
      results,
      unsupportedHint: unsupportedMatch || null,
    };
  }

  // ── Browser UI Wiring (runs only in DOM context) ─────────────────────────
  function initBrowserSearch() {
    if (typeof document === "undefined") return;

    const heroInput = document.getElementById("heroToolSearch");
    const heroClear = document.getElementById("heroSearchClear");
    const heroKbd = document.getElementById("heroSearchKbd");
    const heroDropdown = document.getElementById("heroSearchDropdown");
    const heroWrap = document.getElementById("heroSearchWrap");

    const gridInput = document.getElementById("gridToolSearch");
    const gridClear = document.getElementById("gridSearchClear");
    const toolsGrid = document.getElementById("tGrid");
    const statusEl = document.getElementById("toolsSearchStatus");
    const emptyEl = document.getElementById("toolsEmptyState");
    const filterTabs = Array.from(document.querySelectorAll(".tools-filter-tab"));

    if (!toolsGrid) return;

    // Map live DOM .tcard elements by href so original order & SVG icons stay intact
    const cardNodes = Array.from(toolsGrid.querySelectorAll(".tcard"));
    const cardByHref = new Map();
    const iconHtmlByHref = new Map();

    for (const card of cardNodes) {
      const link = card.querySelector("a[href]");
      if (!link) continue;
      const href = link.getAttribute("href");
      cardByHref.set(href, card);
      const iconEl = card.querySelector(".ticon");
      if (iconEl) iconHtmlByHref.set(href, iconEl.innerHTML);
    }

    let activeCategory = "all";
    let currentQuery = "";
    let activeDropdownIndex = -1;
    let currentDropdownItems = [];

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function syncInputs(val) {
      currentQuery = val;
      if (heroInput && heroInput.value !== val) heroInput.value = val;
      if (gridInput && gridInput.value !== val) gridInput.value = val;
      const hasVal = val.trim().length > 0;
      if (heroClear) heroClear.hidden = !hasVal;
      if (gridClear) gridClear.hidden = !hasVal;
      if (heroKbd) heroKbd.hidden = hasVal;
    }

    function closeDropdown() {
      if (!heroDropdown) return;
      heroDropdown.hidden = true;
      heroInput?.setAttribute("aria-expanded", "false");
      heroInput?.removeAttribute("aria-activedescendant");
      activeDropdownIndex = -1;
    }

    function renderDropdown(searchRes) {
      if (!heroDropdown || !heroInput) return;
      const trimmed = searchRes.query;
      if (!trimmed) {
        closeDropdown();
        return;
      }

      const topHits = searchRes.results.slice(0, 6);
      currentDropdownItems = topHits;
      activeDropdownIndex = -1;

      if (topHits.length === 0) {
        const formatNote = searchRes.unsupportedHint
          ? `PDFMaster runs 100% in your browser for PDF &amp; image tasks — "${escapeHtml(searchRes.unsupportedHint)}" conversion isn't offered.`
          : `Try words like "merge", "shrink", "hide text", "unlock", or "scan".`;
        heroDropdown.innerHTML = `
          <div class="hsd-empty">
            <p class="hsd-empty-title">No matching tool for "${escapeHtml(trimmed)}"</p>
            <p class="hsd-empty-sub">${formatNote}</p>
            <div class="hsd-quick-chips">
              <button type="button" class="hsd-chip" data-suggest="merge">Merge PDF</button>
              <button type="button" class="hsd-chip" data-suggest="compress">Compress PDF</button>
              <button type="button" class="hsd-chip" data-suggest="photo to pdf">Photo to PDF</button>
              <button type="button" class="hsd-chip" data-suggest="unlock">Unlock PDF</button>
              <button type="button" class="hsd-chip" data-suggest="redact">Redact PDF</button>
            </div>
          </div>
        `;
        heroDropdown.hidden = false;
        heroInput.setAttribute("aria-expanded", "true");
        return;
      }

      const totalCount = searchRes.results.length;
      const headLeftHtml = searchRes.correctedQuery
        ? `<span>Showing results for <strong>${escapeHtml(searchRes.correctedQuery)}</strong></span>`
        : `<span>${totalCount} matching tool${totalCount !== 1 ? "s" : ""}</span>`;
      const headRightHtml = searchRes.correctedQuery
        ? `<span>${totalCount} tool${totalCount !== 1 ? "s" : ""}</span>`
        : "";

      const rowsHtml = topHits
        .map((hit, idx) => {
          const t = hit.entry;
          const iconSvg = iconHtmlByHref.get(t.href) || "";
          return `
            <a
              href="${escapeHtml(t.href)}"
              id="hsd-opt-${idx}"
              role="option"
              aria-selected="false"
              class="hsd-item"
            >
              <span class="hsd-icon" aria-hidden="true">${iconSvg}</span>
              <span class="hsd-body">
                <span class="hsd-title-row">
                  <span class="hsd-title">${escapeHtml(t.title)}</span>
                  <span class="hsd-cat">${escapeHtml(t.categoryLabel)}</span>
                </span>
                <span class="hsd-desc">${escapeHtml(t.desc)}</span>
              </span>
              <span class="hsd-arrow" aria-hidden="true">→</span>
            </a>
          `;
        })
        .join("");

      heroDropdown.innerHTML = `
        <div class="hsd-head">
          ${headLeftHtml}
          ${headRightHtml}
        </div>
        <div class="hsd-list">${rowsHtml}</div>
        <div class="hsd-foot">
          <button type="button" class="hsd-scroll-btn" id="hsdJumpGrid">
            View ${totalCount === 1 ? "match" : `all ${totalCount} matches`} in grid ↓
          </button>
          <span class="hsd-kbd-tip">↑↓ navigate · Enter open</span>
        </div>
      `;
      heroDropdown.hidden = false;
      heroInput.setAttribute("aria-expanded", "true");
    }

    function updateDropdownSelection(nextIdx) {
      if (!heroDropdown || !currentDropdownItems.length) return;
      const items = heroDropdown.querySelectorAll(".hsd-item");
      if (!items.length) return;
      items.forEach((el) => {
        el.classList.remove("is-active");
        el.setAttribute("aria-selected", "false");
      });
      activeDropdownIndex =
        ((nextIdx % items.length) + items.length) % items.length;
      const activeEl = items[activeDropdownIndex];
      activeEl.classList.add("is-active");
      activeEl.setAttribute("aria-selected", "true");
      activeEl.scrollIntoView({ block: "nearest" });
      heroInput?.setAttribute("aria-activedescendant", activeEl.id);
    }

    function renderGrid(searchRes) {
      const matchedSet = new Set(searchRes.results.map((r) => r.entry.href));
      const isFiltering = Boolean(searchRes.query) || activeCategory !== "all";

      // Reorder DOM nodes to match relevance order (or original order when unfiltered)
      if (searchRes.query) {
        const orderedCards = searchRes.results
          .map((r) => cardByHref.get(r.entry.href))
          .filter(Boolean);

        for (const card of orderedCards) {
          card.style.display = "flex";
          toolsGrid.appendChild(card);
        }
        for (const card of cardNodes) {
          const href = card.querySelector("a[href]")?.getAttribute("href");
          if (!matchedSet.has(href)) {
            card.style.display = "none";
            toolsGrid.appendChild(card);
          }
        }
      } else {
        // Restore original order from INDEX
        for (const entry of INDEX) {
          const card = cardByHref.get(entry.href);
          if (!card) continue;
          const visible = activeCategory === "all" || entry.category === activeCategory;
          card.style.display = visible ? "flex" : "none";
          toolsGrid.appendChild(card);
        }
      }

      // Status text & empty state
      const count = searchRes.results.length;
      if (statusEl) {
        if (!isFiltering) {
          statusEl.hidden = true;
          statusEl.innerHTML = "";
        } else {
          const statusMsg = searchRes.correctedQuery
            ? `Showing results for <strong>${escapeHtml(searchRes.correctedQuery)}</strong> (${count} of ${INDEX.length} tools)`
            : searchRes.query
              ? `Showing results for <strong>${escapeHtml(searchRes.query)}</strong> (${count} of ${INDEX.length} tools)`
              : `Showing <strong>${count}</strong> of ${INDEX.length} tools`;
          statusEl.hidden = false;
          statusEl.innerHTML = `
            <span>${statusMsg}</span>
            <button type="button" class="status-reset-btn" id="toolsResetBtn">Reset</button>
          `;
        }
      }

      if (emptyEl) {
        if (count === 0) {
          emptyEl.hidden = false;
          const msgEl = emptyEl.querySelector("#emptyQueryMsg");
          const hintEl = emptyEl.querySelector("#emptyFormatHint");
          if (msgEl) {
            msgEl.textContent = searchRes.query
              ? `No tool matched "${searchRes.query}".`
              : "No tools in this category.";
          }
          if (hintEl) {
            hintEl.textContent = searchRes.unsupportedHint
              ? `PDFMaster focuses on 21 browser-based PDF & image tools — "${searchRes.unsupportedHint}" conversion isn't supported yet.`
              : `Try different keywords (e.g. "merge", "shrink", "hide text", "unlock"), or pick a popular tool below:`;
          }
        } else {
          emptyEl.hidden = true;
        }
      }
    }

    function setActiveCategoryTab(cat) {
      activeCategory = cat;
      filterTabs.forEach((t) => {
        const isAct = (t.dataset.filter || "all") === cat;
        t.classList.toggle("active", isAct);
        t.setAttribute("aria-selected", isAct ? "true" : "false");
      });
    }

    function syncUrlQueryParam(rawVal) {
      if (typeof window === "undefined" || !window.history?.replaceState) return;
      const url = new URL(window.location.href);
      if (!url.searchParams.has("q")) return;
      const trimmed = String(rawVal || "").trim();
      if (trimmed) {
        url.searchParams.set("q", trimmed);
      } else {
        url.searchParams.delete("q");
      }
      window.history.replaceState(
        null,
        "",
        url.pathname + url.search + url.hash,
      );
    }

    function applySearch(
      rawVal,
      { showDropdown = false, syncUrl = true } = {},
    ) {
      syncInputs(rawVal);
      if (syncUrl) syncUrlQueryParam(rawVal);
      // When typing a query, search across ALL tools so category filters never hide a valid match
      const effectiveCat = rawVal.trim() ? "all" : activeCategory;
      if (rawVal.trim() && activeCategory !== "all") {
        setActiveCategoryTab("all");
      }

      const searchRes = searchTools(rawVal, effectiveCat);
      renderGrid(searchRes);
      if (showDropdown) {
        renderDropdown(searchRes);
      }
    }

    // Event wiring: Hero Search
    if (heroInput) {
      heroInput.addEventListener("input", () => {
        applySearch(heroInput.value, { showDropdown: true });
      });
      heroInput.addEventListener("focus", () => {
        if (heroInput.value.trim()) {
          renderDropdown(searchTools(heroInput.value, "all"));
        }
      });
      heroInput.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") {
          if (heroDropdown && !heroDropdown.hidden && currentDropdownItems.length) {
            e.preventDefault();
            updateDropdownSelection(activeDropdownIndex + 1);
          }
        } else if (e.key === "ArrowUp") {
          if (heroDropdown && !heroDropdown.hidden && currentDropdownItems.length) {
            e.preventDefault();
            updateDropdownSelection(activeDropdownIndex - 1);
          }
        } else if (e.key === "Enter") {
          const items = heroDropdown ? heroDropdown.querySelectorAll(".hsd-item") : [];
          if (items.length > 0 && heroDropdown && !heroDropdown.hidden) {
            e.preventDefault();
            const target =
              activeDropdownIndex >= 0 ? items[activeDropdownIndex] : items[0];
            if (target) window.location.href = target.getAttribute("href");
          }
        } else if (e.key === "Escape") {
          if (heroDropdown && !heroDropdown.hidden) {
            e.preventDefault();
            closeDropdown();
          } else if (heroInput.value) {
            e.preventDefault();
            applySearch("", { showDropdown: true });
          }
        }
      });
    }

    if (heroClear) {
      heroClear.addEventListener("click", () => {
        applySearch("", { showDropdown: true });
        heroInput?.focus();
      });
    }

    if (heroDropdown) {
      heroDropdown.addEventListener("click", (e) => {
        const chip = e.target.closest(".hsd-chip[data-suggest]");
        if (chip) {
          applySearch(chip.dataset.suggest, { showDropdown: true });
          heroInput?.focus();
          return;
        }
        const jumpBtn = e.target.closest("#hsdJumpGrid");
        if (jumpBtn) {
          closeDropdown();
          document.getElementById("tools")?.scrollIntoView({ behavior: "smooth" });
        }
      });
    }

    // Event wiring: Grid Search & Tabs
    if (gridInput) {
      gridInput.addEventListener("input", () => {
        applySearch(gridInput.value, { showDropdown: false });
        closeDropdown();
      });
      gridInput.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && gridInput.value) {
          e.preventDefault();
          applySearch("", { showDropdown: false });
        }
      });
    }

    if (gridClear) {
      gridClear.addEventListener("click", () => {
        applySearch("", { showDropdown: false });
        gridInput?.focus();
      });
    }

    filterTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const nextCat = tab.dataset.filter || "all";
        setActiveCategoryTab(nextCat);
        if (currentQuery.trim()) {
          syncInputs("");
          syncUrlQueryParam("");
          closeDropdown();
        }
        renderGrid(searchTools("", activeCategory));
      });
    });

    // Delegated Reset buttons in status bar and empty state
    document.addEventListener("click", (e) => {
      if (e.target.closest("#toolsResetBtn, #emptyResetBtn")) {
        setActiveCategoryTab("all");
        applySearch("", { showDropdown: false });
        closeDropdown();
        return;
      }
      const emptyChip = e.target.closest(".empty-chip[data-suggest]");
      if (emptyChip) {
        applySearch(emptyChip.dataset.suggest, { showDropdown: false });
        return;
      }
      if (heroWrap && !heroWrap.contains(e.target)) {
        closeDropdown();
      }
    });

    // Global "/" keyboard shortcut to jump to Hero Search
    document.addEventListener("keydown", (e) => {
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")
      ) {
        e.preventDefault();
        heroInput?.focus();
        heroInput?.select();
      }
    });

    // Hydrate SearchAction / deep-linked "?q=..." queries automatically on load
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery && initialQuery.trim()) {
      applySearch(initialQuery.trim(), { showDropdown: false, syncUrl: false });
      document.getElementById("tools")?.scrollIntoView({
        behavior: "instant",
        block: "start",
      });
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initBrowserSearch);
    } else {
      initBrowserSearch();
    }
  }

  const api = {
    TOOL_PROFILES,
    normalizeText,
    phoneticKey,
    weightedDamerau,
    searchTools,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    globalScope.PDFMasterToolSearch = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
