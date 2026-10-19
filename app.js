const fileInput = document.getElementById("fileInput");
const dropzone = document.getElementById("dropzone");
const queue = document.getElementById("queue");
const imageGrid = document.getElementById("imageGrid");
const fileCount = document.getElementById("fileCount");
const addMore = document.getElementById("addMore");
const downloadAll = document.getElementById("downloadAll");
const clearAll = document.getElementById("clearAll");
const quality = document.getElementById("quality");
const qualityValue = document.getElementById("qualityValue");
const sizePreset = document.getElementById("sizePreset");
const customWidth = document.getElementById("customWidth");
const customWidthRow = document.getElementById("customWidthRow");
const targetSize = document.getElementById("targetSize");
const keepDimensions = document.getElementById("keepDimensions");
const applySettings = document.getElementById("applySettings");
const totalOriginal = document.getElementById("totalOriginal");
const totalCompressed = document.getElementById("totalCompressed");
const totalSaved = document.getElementById("totalSaved");
const savingsBar = document.getElementById("savingsBar");
const toastRegion = document.getElementById("toastRegion");
const compareDialog = document.getElementById("compareDialog");
const compareTitle = document.getElementById("compareTitle");
const compareOriginal = document.getElementById("compareOriginal");
const compareResult = document.getElementById("compareResult");
const compareStage = document.getElementById("compareStage");
const compareDivider = document.getElementById("compareDivider");
const compareRange = document.getElementById("compareRange");
const compareMeta = document.getElementById("compareMeta");
const closeCompare = document.getElementById("closeCompare");
const year = document.getElementById("year");

const pdfDropzone = document.getElementById("pdfDropzone");
const pdfInput = document.getElementById("pdfInput");
const pdfList = document.getElementById("pdfList");
const pdfThumbs = document.getElementById("pdfThumbs");
const pdfCount = document.getElementById("pdfCount");
const pdfPageCount = document.getElementById("pdfPageCount");
const pdfAddMore = document.getElementById("pdfAddMore");
const pdfClear = document.getElementById("pdfClear");
const pdfQuality = document.getElementById("pdfQuality");
const pdfQualityValue = document.getElementById("pdfQualityValue");
const createPdf = document.getElementById("createPdf");
const pdfProgress = document.getElementById("pdfProgress");
const pdfStatus = document.getElementById("pdfStatus");
const pdfResult = document.getElementById("pdfResult");
const pdfResultName = document.getElementById("pdfResultName");
const pdfResultMeta = document.getElementById("pdfResultMeta");
const pdfDownloadAgain = document.getElementById("pdfDownloadAgain");

const FORMATS = {
  "image/webp": { label: "WebP", ext: "webp" },
  "image/jpeg": { label: "JPEG", ext: "jpg" },
  "image/png": { label: "PNG", ext: "png" }
};

const INPUT_LABELS = {
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WEBP",
  "image/gif": "GIF",
  "image/bmp": "BMP",
  "image/avif": "AVIF",
  "image/svg+xml": "SVG",
  "image/tiff": "TIFF",
  "image/heic": "HEIC",
  "image/heif": "HEIF"
};

const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif|bmp|avif|svg|tiff?|heic|heif)$/i;
const MAX_CANVAS_DIMENSION = 7680;
const MAX_CANVAS_PIXELS = 50000000;
const downloadAllMarkup = downloadAll.innerHTML;
const state = {
  items: [],
  settings: {
    format: "image/webp",
    quality: 82,
    resizeMode: "original",
    resizeValue: null,
    targetSize: 0,
    keepDimensions: false
  },
  dirty: false,
  processing: false,
  pendingRecompress: false,
  compareId: null
};

const pdfState = {
  items: [],
  pageSize: "fit",
  quality: 88,
  busy: false,
  lastBlob: null,
  lastName: ""
};

let crcTable;

function makeId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `image-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return entities[character];
  });
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  if (index === 0) {
    return `${Math.round(value)} B`;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(value >= 10 ? 1 : 2)} ${units[index]}`;
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-US").format(value);
}

function formatTargetLabel(bytes) {
  if (!bytes) {
    return "Auto";
  }
  const kilobytes = bytes / 1024;
  return `${Number.isInteger(kilobytes) ? kilobytes : kilobytes.toFixed(0)} KB`;
}

function inputLabel(file) {
  if (file.type && INPUT_LABELS[file.type]) {
    return INPUT_LABELS[file.type];
  }
  if (file.type && file.type.startsWith("image/")) {
    return file.type.slice(6).toUpperCase();
  }
  const extension = file.name.split(".").pop();
  return extension ? extension.toUpperCase() : "IMAGE";
}

function isImageFile(file) {
  return (file.type && file.type.startsWith("image/")) || IMAGE_EXTENSION.test(file.name);
}

function sanitizeBaseName(name) {
  const raw = name.replace(/\.[^.]+$/, "").trim() || "image";
  return raw
    .normalize("NFKD")
    .replace(/[^\w\s.-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 72) || "image";
}

function outputFileName(name, format) {
  return `${sanitizeBaseName(name)}-compressed.${FORMATS[format].ext}`;
}

function setComparePosition(value) {
  const position = Math.max(0, Math.min(100, Number(value) || 0));
  compareRange.value = String(position);
  compareResult.style.clipPath = `inset(0 ${100 - position}% 0 0)`;
  compareDivider.style.left = `${position}%`;
}

function toast(message, type = "success") {
  const node = document.createElement("div");
  node.className = `toast ${type === "error" ? "error" : ""}`.trim();
  node.textContent = message;
  toastRegion.appendChild(node);
  while (toastRegion.children.length > 3) {
    toastRegion.firstElementChild.remove();
  }
  window.setTimeout(() => {
    node.classList.add("leaving");
    window.setTimeout(() => node.remove(), 260);
  }, 3200);
}

function updateQualityDisplay() {
  const isLossless = state.settings.format === "image/png";
  const hasTarget = state.settings.targetSize > 0 && !isLossless;
  const percentage = ((Number(quality.value) - Number(quality.min)) / (Number(quality.max) - Number(quality.min))) * 100;
  quality.style.setProperty("--pct", `${percentage}%`);
  quality.disabled = isLossless || hasTarget;
  targetSize.disabled = isLossless;
  keepDimensions.disabled = isLossless || state.settings.targetSize === 0;

  if (isLossless) {
    qualityValue.textContent = "Lossless";
  } else if (hasTarget) {
    qualityValue.textContent = `≤ ${formatTargetLabel(state.settings.targetSize)}`;
  } else {
    qualityValue.textContent = `${state.settings.quality}%`;
  }

  qualityValue.classList.toggle("lossless", isLossless || hasTarget);
}

function updateApplyVisibility() {
  applySettings.hidden = !(state.items.length > 0 && state.dirty);
  applySettings.disabled = state.processing;
}

function updateActions() {
  downloadAll.disabled = !state.items.some((item) => item.status === "done");
  applySettings.disabled = state.processing;
}

function markSettingsDirty() {
  state.dirty = true;
  updateApplyVisibility();
}

function renderSummary() {
  const done = state.items.filter((item) => item.status === "done");
  const originalTotal = done.reduce((sum, item) => sum + item.originalSize, 0);
  const compressedTotal = done.reduce((sum, item) => sum + item.resultSize, 0);

  if (!done.length) {
    totalOriginal.textContent = "—";
    totalCompressed.textContent = "—";
    totalSaved.textContent = "—";
    totalSaved.classList.remove("negative");
    savingsBar.style.width = "0%";
    savingsBar.classList.remove("negative");
    return;
  }

  const saved = originalTotal > 0 ? 1 - compressedTotal / originalTotal : 0;
  const percentage = Math.round(saved * 100);
  totalOriginal.textContent = formatBytes(originalTotal);
  totalCompressed.textContent = formatBytes(compressedTotal);
  totalSaved.textContent = `${percentage}%`;
  totalSaved.classList.toggle("negative", percentage < 0);
  savingsBar.style.width = `${Math.max(0, Math.min(100, percentage))}%`;
  savingsBar.classList.toggle("negative", percentage < 0);
}

function cardMarkup(item) {
  const target = FORMATS[item.outputMime] || FORMATS[state.settings.format];
  const complete = item.status === "done";
  const busy = item.status === "processing" || item.status === "queued";
  const inputType = inputLabel(item.file);
  const displayWidth = complete ? item.resultWidth : item.width;
  const displayHeight = complete ? item.resultHeight : item.height;
  const qualityTag = complete && item.qualityUsed ? ` · Q${item.qualityUsed}` : "";
  const dimensions = displayWidth && displayHeight
    ? `${formatNumber(displayWidth)} × ${formatNumber(displayHeight)} · ${inputType}${qualityTag}`
    : `Reading image · ${inputType}`;

  let resultMarkup = `<p class="result-pending">${item.status === "processing" ? escapeHtml(item.phase || "Optimizing image…") : "Waiting to optimize…"}</p>`;

  if (item.status === "error") {
    resultMarkup = `
      <div class="card-error">
        ${escapeHtml(item.error || "This image could not be processed.")}
        <button class="retry-btn" type="button" data-action="retry">Try again</button>
      </div>`;
  }

  if (complete) {
    const savings = item.originalSize > 0 ? 1 - item.resultSize / item.originalSize : 0;
    const percentage = Math.round(savings * 100);
    const badgeClass = percentage > 0 ? "" : percentage === 0 ? "neutral" : "negative";
    const badgeText = percentage > 0
      ? `${percentage}% smaller`
      : percentage === 0
        ? "Same size"
        : `${Math.abs(percentage)}% larger`;

    resultMarkup = `
      <div class="result-row">
        <div class="result-size">
          <strong>${formatBytes(item.resultSize)}</strong>
          <span>${formatBytes(item.originalSize)}</span>
        </div>
        <span class="savings-badge ${badgeClass}">${badgeText}</span>
      </div>
      ${item.resizedForTarget ? `<p class="target-missed">Smart-resized to ${formatNumber(item.resultWidth)} × ${formatNumber(item.resultHeight)} to hit ${formatTargetLabel(item.targetBytes)} at high quality.</p>` : ""}
      ${item.targetMissed ? `<p class="target-missed">Target not reachable at safe quality — smallest clean file used (Q${QUALITY_FLOOR}).</p>` : ""}`;
  }

  return `
    <article class="image-card" data-id="${escapeHtml(item.id)}">
      <div class="card-preview" data-action="${complete ? "compare" : "none"}">
        <img src="${escapeHtml(item.originalUrl)}" alt="${escapeHtml(item.file.name)}">
        <span class="format-pill">→ <span>${escapeHtml(target.label)}</span></span>
        ${busy ? `<div class="card-processing"><span class="spinner"></span><span>${item.status === "processing" ? escapeHtml(item.phase || "Optimizing") : "Queued"}</span></div>` : ""}
      </div>
      <div class="card-body">
        <div class="card-file">
          <div class="file-meta">
            <p class="file-name" title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</p>
            <p class="file-detail">${dimensions}</p>
          </div>
          <button class="remove-btn" type="button" data-action="remove" aria-label="Remove ${escapeHtml(item.file.name)}" title="Remove image">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3.5 5.5h13"/>
              <path d="M8 5.5V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5"/>
              <path d="m5.5 5.5.7 10a1.5 1.5 0 0 0 1.5 1.4h4.6a1.5 1.5 0 0 0 1.5-1.4l.7-10"/>
            </svg>
          </button>
        </div>
        ${resultMarkup}
        <div class="card-footer">
          <button class="compare-btn" type="button" data-action="compare" ${complete ? "" : "disabled"}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/>
              <path d="M8 2.5v11"/>
            </svg>
            Compare
          </button>
          <button class="download-btn" type="button" data-action="download" ${complete ? "" : "disabled"}>
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M8 2v7.5"/>
              <path d="m5 7 3 3 3-3"/>
              <path d="M3 12.5h10"/>
            </svg>
            Download
          </button>
        </div>
      </div>
    </article>`;
}

function renderGrid() {
  imageGrid.innerHTML = state.items.map(cardMarkup).join("");
}

function updateCard(item) {
  const element = imageGrid.querySelector(`[data-id="${item.id}"]`);
  if (!element) {
    return;
  }
  element.outerHTML = cardMarkup(item);
}

function renderAll() {
  const hasItems = state.items.length > 0;
  queue.hidden = !hasItems;
  fileCount.textContent = String(state.items.length);
  if (hasItems) {
    renderGrid();
  } else {
    imageGrid.innerHTML = "";
    state.dirty = false;
  }
  renderSummary();
  updateApplyVisibility();
  updateActions();
}

function addFiles(fileList) {
  const files = Array.from(fileList || []).filter(isImageFile);
  if (!files.length) {
    toast("Those files are not images.", "error");
    return;
  }

  files.forEach((file) => {
    state.items.push({
      id: makeId(),
      file,
      originalUrl: URL.createObjectURL(file),
      originalSize: file.size,
      width: null,
      height: null,
      resultWidth: null,
      resultHeight: null,
      resultBlob: null,
      resultUrl: null,
      resultSize: 0,
      outputName: "",
      outputMime: "",
      qualityUsed: null,
      targetMissed: false,
      phase: "",
      status: "queued",
      error: "",
      duration: 0
    });
  });

  renderAll();
  toast(`${files.length} ${files.length === 1 ? "image" : "images"} added`);
  scheduleProcessing();
}

function removeItem(id) {
  const index = state.items.findIndex((item) => item.id === id);
  if (index === -1) {
    return;
  }
  const [item] = state.items.splice(index, 1);
  URL.revokeObjectURL(item.originalUrl);
  if (item.resultUrl) {
    URL.revokeObjectURL(item.resultUrl);
  }
  if (state.compareId === item.id && compareDialog.open) {
    compareDialog.close();
  }
  if (!state.items.length) {
    state.dirty = false;
    state.pendingRecompress = false;
  }
  renderAll();
}

function clearWorkspace() {
  if (!state.items.length) {
    return;
  }
  if (!window.confirm("Remove all images from this session?")) {
    return;
  }
  state.items.forEach((item) => {
    URL.revokeObjectURL(item.originalUrl);
    if (item.resultUrl) {
      URL.revokeObjectURL(item.resultUrl);
    }
  });
  state.items = [];
  state.dirty = false;
  state.pendingRecompress = false;
  if (compareDialog.open) {
    compareDialog.close();
  }
  renderAll();
  toast("Workspace cleared");
}

function loadHtmlImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Unsupported image format."));
    image.src = url;
  });
}

async function decodeImage(file) {
  if ("createImageBitmap" in window) {
    const attempts = [
      () => createImageBitmap(file, { imageOrientation: "from-image" }),
      () => createImageBitmap(file)
    ];
    for (const attempt of attempts) {
      try {
        const bitmap = await attempt();
        if (!bitmap.width || !bitmap.height) {
          bitmap.close();
          continue;
        }
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close()
        };
      } catch {
        continue;
      }
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const image = await loadHtmlImage(url);
    if (!image.naturalWidth || !image.naturalHeight) {
      throw new Error("Unsupported image format.");
    }
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => URL.revokeObjectURL(url)
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function canvasToBlob(canvas, type, qualityValue) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("This browser could not encode the image."));
      }
    }, type, qualityValue);
  });
}

function computeTargetSize(width, height, settings) {
  let scale = 1;

  if (settings.resizeMode === "preset" && settings.resizeValue) {
    scale = settings.resizeValue / Math.max(width, height);
  } else if (settings.resizeMode === "custom" && settings.resizeValue) {
    scale = settings.resizeValue / width;
  }

  let targetWidth = Math.max(1, Math.round(width * scale));
  let targetHeight = Math.max(1, Math.round(height * scale));

  const dimensionScale = Math.min(
    1,
    MAX_CANVAS_DIMENSION / targetWidth,
    MAX_CANVAS_DIMENSION / targetHeight
  );
  targetWidth = Math.max(1, Math.floor(targetWidth * dimensionScale));
  targetHeight = Math.max(1, Math.floor(targetHeight * dimensionScale));

  if (targetWidth * targetHeight > MAX_CANVAS_PIXELS) {
    const pixelScale = Math.sqrt(MAX_CANVAS_PIXELS / (targetWidth * targetHeight));
    targetWidth = Math.max(1, Math.floor(targetWidth * pixelScale));
    targetHeight = Math.max(1, Math.floor(targetHeight * pixelScale));
  }

  return { width: targetWidth, height: targetHeight };
}

function drawHighQuality(context, source, sourceWidth, sourceHeight, targetWidth, targetHeight) {
  if (targetWidth <= sourceWidth && targetHeight <= sourceHeight) {
    context.drawImage(source, 0, 0, targetWidth, targetHeight);
    return;
  }

  let current = source;
  let currentWidth = sourceWidth;
  let currentHeight = sourceHeight;

  while (currentWidth * 2 <= targetWidth && currentHeight * 2 <= targetHeight) {
    const nextWidth = Math.min(targetWidth, Math.round(currentWidth * 2));
    const nextHeight = Math.min(targetHeight, Math.round(currentHeight * 2));
    const step = document.createElement("canvas");
    step.width = nextWidth;
    step.height = nextHeight;
    const stepContext = step.getContext("2d");
    if (!stepContext) {
      break;
    }
    stepContext.imageSmoothingEnabled = true;
    stepContext.imageSmoothingQuality = "high";
    stepContext.drawImage(current, 0, 0, nextWidth, nextHeight);
    current = step;
    currentWidth = nextWidth;
    currentHeight = nextHeight;
  }

  context.drawImage(current, 0, 0, targetWidth, targetHeight);
}

function sharpenCanvas(canvas, amount) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || amount <= 0) {
    return;
  }

  const width = canvas.width;
  const height = canvas.height;
  const bandHeight = 144;

  for (let startY = 0; startY < height; startY += bandHeight) {
    const endY = Math.min(height, startY + bandHeight);
    const sourceY = Math.max(0, startY - 1);
    const sourceHeight = Math.min(height, endY + 1) - sourceY;
    const image = context.getImageData(0, sourceY, width, sourceHeight);
    const data = image.data;
    const pixelCount = width * sourceHeight;
    const luma = new Uint8Array(pixelCount);
    const blurred = new Uint8Array(pixelCount);

    for (let pixel = 0; pixel < pixelCount; pixel += 1) {
      const index = pixel * 4;
      luma[pixel] = (data[index] * 77 + data[index + 1] * 150 + data[index + 2] * 29) >> 8;
    }

    for (let y = 0; y < sourceHeight; y += 1) {
      const row = y * width;
      for (let x = 0; x < width; x += 1) {
        const index = row + x;
        const left = x > 0 ? luma[index - 1] : luma[index];
        const right = x < width - 1 ? luma[index + 1] : luma[index];
        blurred[index] = (left + luma[index] * 2 + right) >> 2;
      }
    }

    const outputHeight = endY - startY;
    const output = new Uint8ClampedArray(width * outputHeight * 4);

    for (let y = startY; y < endY; y += 1) {
      const centerY = y - sourceY;
      const up = (centerY > 0 ? centerY - 1 : centerY) * width;
      const center = centerY * width;
      const down = (centerY < sourceHeight - 1 ? centerY + 1 : centerY) * width;
      const outRow = (y - startY) * width * 4;
      const srcRow = center * 4;

      for (let x = 0; x < width; x += 1) {
        const blurredLuma = (blurred[up + x] + blurred[center + x] * 2 + blurred[down + x]) >> 2;
        const delta = amount * (luma[center + x] - blurredLuma);
        const index = x * 4;
        const source = srcRow + index;
        output[outRow + index] = data[source] + delta;
        output[outRow + index + 1] = data[source + 1] + delta;
        output[outRow + index + 2] = data[source + 2] + delta;
        output[outRow + index + 3] = data[source + 3];
      }
    }

    context.putImageData(new ImageData(output, width, outputHeight), 0, startY);
  }
}

const QUALITY_FLOOR = 50;
const QUALITY_TARGET_RESIZED = 62;
const MAX_QUALITY = 96;

async function searchQuality(canvas, mime, targetBytes, floor) {
  let low = floor;
  let high = MAX_QUALITY;
  let best = null;

  while (low <= high) {
    const candidate = Math.round((low + high) / 2);
    const blob = await canvasToBlob(canvas, mime, candidate / 100);
    if (blob.size <= targetBytes) {
      best = { blob, quality: candidate, missed: false };
      low = candidate + 1;
    } else {
      high = candidate - 1;
    }
  }

  if (!best) {
    return {
      blob: await canvasToBlob(canvas, mime, floor / 100),
      quality: floor,
      missed: true
    };
  }

  return best;
}

function shrinkCanvas(canvas, factor) {
  const width = Math.max(1, Math.round(canvas.width * factor));
  const height = Math.max(1, Math.round(canvas.height * factor));
  const smaller = document.createElement("canvas");
  smaller.width = width;
  smaller.height = height;
  const context = smaller.getContext("2d", { alpha: true });
  if (!context) {
    return null;
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  drawHighQuality(context, canvas, canvas.width, canvas.height, width, height);
  return smaller;
}

async function encodeForTarget(canvas, mime, targetBytes, allowResize) {
  const full = await searchQuality(canvas, mime, targetBytes, QUALITY_FLOOR);
  if (!full.missed) {
    return { ...full, canvas, resized: false };
  }

  if (!allowResize) {
    return { ...full, canvas, resized: false, missed: true };
  }

  let current = canvas;
  let base = full;

  for (let round = 0; round < 2; round += 1) {
    const ratio = Math.sqrt(targetBytes / base.blob.size);
    const factor = Math.max(0.55, Math.min(0.93, ratio * 0.97));
    const smaller = shrinkCanvas(current, factor);
    if (!smaller) {
      break;
    }

    const found = await searchQuality(smaller, mime, targetBytes, QUALITY_TARGET_RESIZED);
    if (!found.missed) {
      return { ...found, canvas: smaller, resized: true };
    }

    current = smaller;
    base = found;
  }

  return { ...full, canvas, resized: false, missed: true };
}

async function processItem(item) {
  const settings = { ...state.settings };
  const target = FORMATS[settings.format];
  item.outputMime = settings.format;
  item.status = "processing";
  item.phase = "Optimizing";
  item.error = "";
  item.qualityUsed = null;
  updateCard(item);
  const started = performance.now();
  let decoded;

  try {
    decoded = await decodeImage(item.file);
    if (!state.items.includes(item)) {
      return;
    }

    item.width = decoded.width;
    item.height = decoded.height;

    const targetDimensions = computeTargetSize(decoded.width, decoded.height, settings);
    const width = targetDimensions.width;
    const height = targetDimensions.height;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: settings.format !== "image/jpeg" });
    if (!context) {
      throw new Error("Canvas is not available in this browser.");
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";

    if (settings.format === "image/jpeg") {
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
    }

    drawHighQuality(context, decoded.source, decoded.width, decoded.height, width, height);

    const upscaleFactor = width / decoded.width;
    if (upscaleFactor >= 1.4) {
      item.phase = "Sharpening detail";
      updateCard(item);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      const sharpenAmount = Math.min(0.62, 0.34 + 0.18 * Math.log2(upscaleFactor));
      sharpenCanvas(canvas, sharpenAmount);
    }

    let blob;
    let outputWidth = width;
    let outputHeight = height;
    item.targetBytes = settings.targetSize;
    item.resizedForTarget = false;

    if (settings.targetSize > 0 && settings.format !== "image/png") {
      item.phase = `Hitting ${formatTargetLabel(settings.targetSize)}`;
      updateCard(item);
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      const allowResize = !settings.keepDimensions && (settings.resizeMode !== "preset" || settings.resizeValue <= 2560);
      const encoded = await encodeForTarget(canvas, settings.format, settings.targetSize, allowResize);
      blob = encoded.blob;
      item.qualityUsed = encoded.quality;
      item.targetMissed = encoded.missed;
      item.resizedForTarget = encoded.resized;
      outputWidth = encoded.canvas.width;
      outputHeight = encoded.canvas.height;
    } else {
      blob = await canvasToBlob(canvas, settings.format, settings.quality / 100);
      item.targetMissed = false;
    }

    if (blob.type && blob.type.toLowerCase() !== settings.format) {
      throw new Error(`${target.label} encoding is not supported by this browser.`);
    }
    if (!state.items.includes(item)) {
      return;
    }

    if (item.resultUrl) {
      URL.revokeObjectURL(item.resultUrl);
    }

    item.resultBlob = blob;
    item.resultUrl = URL.createObjectURL(blob);
    item.resultSize = blob.size;
    item.resultWidth = outputWidth;
    item.resultHeight = outputHeight;
    item.outputName = outputFileName(item.file.name, settings.format);
    item.duration = performance.now() - started;
    item.status = "done";
  } catch (error) {
    if (state.items.includes(item)) {
      item.status = "error";
      item.error = error && error.message
        ? error.message
        : "This image could not be processed. It may be damaged or unsupported.";
    }
  } finally {
    if (decoded) {
      decoded.close();
    }
    if (state.items.includes(item)) {
      updateCard(item);
    }
    renderSummary();
    updateActions();
  }
}

async function processLoop() {
  state.processing = true;
  updateActions();
  try {
    while (true) {
      const next = state.items.find((item) => item.status === "queued");
      if (!next) {
        break;
      }
      await processItem(next);
    }
  } finally {
    state.processing = false;
    if (state.pendingRecompress) {
      recompressAll();
    } else {
      updateActions();
      renderSummary();
    }
  }
}

function scheduleProcessing() {
  if (state.processing) {
    return;
  }
  void processLoop();
}

function recompressAll() {
  state.pendingRecompress = false;
  state.dirty = false;
  updateApplyVisibility();
  if (!state.items.length) {
    return;
  }
  if (compareDialog.open) {
    compareDialog.close();
  }
  state.items.forEach((item) => {
    item.status = "queued";
    item.error = "";
    updateCard(item);
  });
  renderSummary();
  toast("Applying your new settings");
  scheduleProcessing();
}

function requestRecompress() {
  state.dirty = false;
  updateApplyVisibility();
  if (!state.items.length) {
    return;
  }
  if (state.processing) {
    state.pendingRecompress = true;
    toast("New settings will apply when this pass finishes");
    return;
  }
  recompressAll();
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

function downloadItem(item) {
  if (!item.resultBlob || item.status !== "done") {
    return;
  }
  downloadBlob(item.resultBlob, item.outputName);
}

async function downloadEverything() {
  const completed = state.items.filter((item) => item.status === "done" && item.resultBlob);
  if (!completed.length) {
    toast("No optimized images are ready yet.", "error");
    return;
  }
  if (completed.length === 1) {
    downloadItem(completed[0]);
    return;
  }

  downloadAll.disabled = true;
  downloadAll.textContent = "Packing…";
  try {
    const archive = await createZip(completed);
    const date = new Date().toISOString().slice(0, 10);
    downloadBlob(archive, `pixelpress-${date}.zip`);
    toast(`${completed.length} images packed into one ZIP`);
  } catch {
    toast("The ZIP could not be created. Try downloading individually.", "error");
  } finally {
    downloadAll.innerHTML = downloadAllMarkup;
    updateActions();
  }
}

function openCompare(item) {
  if (item.status !== "done" || !item.resultUrl) {
    return;
  }
  state.compareId = item.id;
  compareTitle.textContent = item.file.name;
  compareOriginal.src = item.originalUrl;
  compareResult.src = item.resultUrl;
  compareMeta.textContent = `${formatBytes(item.originalSize)} → ${formatBytes(item.resultSize)} · ${formatNumber(item.resultWidth)} × ${formatNumber(item.resultHeight)} · ${FORMATS[item.outputMime].label}`;
  setComparePosition(50);
  if (!compareDialog.open) {
    compareDialog.showModal();
  }
}

function getCrcTable() {
  if (crcTable) {
    return crcTable;
  }
  crcTable = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    crcTable[index] = value >>> 0;
  }
  return crcTable;
}

function crc32(bytes) {
  const table = getCrcTable();
  let value = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    value = table[(value ^ bytes[index]) & 0xff] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

function uniqueArchiveName(name, used) {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let counter = 2;
  let candidate = `${base}-${counter}${extension}`;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${base}-${counter}${extension}`;
  }
  used.add(candidate);
  return candidate;
}

async function createZip(items) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  const usedNames = new Set();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let offset = 0;

  for (const item of items) {
    const nameBytes = encoder.encode(uniqueArchiveName(item.outputName, usedNames));
    const data = new Uint8Array(await item.resultBlob.arrayBuffer());
    const checksum = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, dosTime, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    localParts.push(local, data);

    const central = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, dosTime, true);
    centralView.setUint16(14, dosDate, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);

    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, items.length, true);
  endView.setUint16(10, items.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  endView.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

function dateStamp() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0")
  ].join("-");
}

function pdfRasterSize(width, height) {
  let targetWidth = width;
  let targetHeight = height;
  const dimensionScale = Math.min(
    1,
    MAX_CANVAS_DIMENSION / targetWidth,
    MAX_CANVAS_DIMENSION / targetHeight
  );
  targetWidth = Math.max(1, Math.floor(targetWidth * dimensionScale));
  targetHeight = Math.max(1, Math.floor(targetHeight * dimensionScale));

  if (targetWidth * targetHeight > MAX_CANVAS_PIXELS) {
    const pixelScale = Math.sqrt(MAX_CANVAS_PIXELS / (targetWidth * targetHeight));
    targetWidth = Math.max(1, Math.floor(targetWidth * pixelScale));
    targetHeight = Math.max(1, Math.floor(targetHeight * pixelScale));
  }

  return { width: targetWidth, height: targetHeight };
}

function pdfGeometry(width, height, pageSize) {
  if (pageSize === "fit") {
    return {
      pageWidth: width * 0.75,
      pageHeight: height * 0.75,
      drawWidth: width * 0.75,
      drawHeight: height * 0.75,
      x: 0,
      y: 0
    };
  }

  let pageWidth = pageSize === "a4" ? 595.28 : 612;
  let pageHeight = pageSize === "a4" ? 841.89 : 792;
  if (width > height) {
    [pageWidth, pageHeight] = [pageHeight, pageWidth];
  }

  const margin = 24;
  const scale = Math.min(
    (pageWidth - margin * 2) / width,
    (pageHeight - margin * 2) / height
  );
  const drawWidth = width * scale;
  const drawHeight = height * scale;

  return {
    pageWidth,
    pageHeight,
    drawWidth,
    drawHeight,
    x: (pageWidth - drawWidth) / 2,
    y: (pageHeight - drawHeight) / 2
  };
}

async function rasterizeForPdf(file, qualityValue) {
  const decoded = await decodeImage(file);

  try {
    const size = pdfRasterSize(decoded.width, decoded.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      throw new Error("Canvas is not available in this browser.");
    }

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size.width, size.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded.source, 0, 0, size.width, size.height);

    const blob = await canvasToBlob(canvas, "image/jpeg", qualityValue);
    return {
      jpeg: new Uint8Array(await blob.arrayBuffer()),
      width: size.width,
      height: size.height
    };
  } finally {
    decoded.close();
  }
}

function buildPdf(pages, pageSize) {
  const encoder = new TextEncoder();
  const chunks = [];
  let byteLength = 0;

  const push = (part) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    chunks.push(bytes);
    byteLength += bytes.length;
  };

  const offsets = [];
  const writeObject = (id, parts) => {
    offsets[id] = byteLength;
    push(`${id} 0 obj\n`);
    parts.forEach(push);
    push("\nendobj\n");
  };

  push("%PDF-1.4\n");
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  let nextId = 3;
  const pageIds = [];

  pages.forEach((page) => {
    const geometry = pdfGeometry(page.width, page.height, pageSize);
    const imageId = nextId;
    const contentId = nextId + 1;
    const pageId = nextId + 2;
    nextId += 3;

    writeObject(imageId, [
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      page.jpeg,
      "\nendstream"
    ]);

    const content = `q\n${geometry.drawWidth.toFixed(2)} 0 0 ${geometry.drawHeight.toFixed(2)} ${geometry.x.toFixed(2)} ${geometry.y.toFixed(2)} cm\n/Im0 Do\nQ\n`;
    const contentBytes = encoder.encode(content);
    writeObject(contentId, [
      `<< /Length ${contentBytes.length} >>\nstream\n`,
      contentBytes,
      "\nendstream"
    ]);

    writeObject(pageId, [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${geometry.pageWidth.toFixed(2)} ${geometry.pageHeight.toFixed(2)}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`
    ]);

    pageIds.push(pageId);
  });

  writeObject(2, [
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`
  ]);
  writeObject(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);

  const xrefOffset = byteLength;
  let xref = `xref\n0 ${nextId}\n0000000000 65535 f \n`;
  for (let id = 1; id < nextId; id += 1) {
    xref += `${String(offsets[id] || 0).padStart(10, "0")} 00000 n \n`;
  }
  push(xref);
  push(`trailer\n<< /Size ${nextId} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return new Blob(chunks, { type: "application/pdf" });
}

function pdfThumbMarkup(item, index) {
  return `
    <figure class="pdf-thumb" data-id="${escapeHtml(item.id)}">
      <img src="${escapeHtml(item.url)}" alt="${escapeHtml(item.file.name)}">
      <span class="pdf-thumb-index">${String(index + 1).padStart(2, "0")}</span>
      <button class="pdf-thumb-remove" type="button" data-pdf-action="remove" aria-label="Remove ${escapeHtml(item.file.name)}" title="Remove page">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <path d="m4 4 8 8M12 4 4 12"/>
        </svg>
      </button>
      <figcaption class="pdf-thumb-name" title="${escapeHtml(item.file.name)}">${escapeHtml(item.file.name)}</figcaption>
    </figure>`;
}

function pdfPageLabel() {
  if (pdfState.pageSize === "fit") {
    return "Pages match each image's aspect ratio.";
  }
  return pdfState.pageSize === "a4" ? "Images are fitted to A4 pages." : "Images are fitted to Letter pages.";
}

function renderPdf() {
  const count = pdfState.items.length;
  const hasItems = count > 0;

  pdfCount.textContent = String(count);
  pdfPageCount.textContent = String(count);
  pdfList.hidden = !hasItems;
  pdfDropzone.hidden = hasItems;
  createPdf.disabled = pdfState.busy || !hasItems;

  if (hasItems) {
    pdfThumbs.innerHTML = pdfState.items.map(pdfThumbMarkup).join("");
  } else {
    pdfThumbs.innerHTML = "";
  }

  if (!pdfState.busy) {
    pdfStatus.textContent = hasItems
      ? `${count} page${count === 1 ? "" : "s"} ready. ${pdfPageLabel()}`
      : "Add images to begin.";
  }
}

function addPdfFiles(fileList) {
  if (pdfState.busy) {
    return;
  }

  const files = Array.from(fileList || []).filter(isImageFile);
  if (!files.length) {
    toast("Those files are not images.", "error");
    return;
  }

  files.forEach((file) => {
    pdfState.items.push({
      id: makeId(),
      file,
      url: URL.createObjectURL(file)
    });
  });

  pdfState.lastBlob = null;
  pdfState.lastName = "";
  pdfResult.hidden = true;
  renderPdf();
  toast(`${files.length} ${files.length === 1 ? "page" : "pages"} added to the PDF`);
}

function removePdfItem(id) {
  if (pdfState.busy) {
    return;
  }
  const index = pdfState.items.findIndex((item) => item.id === id);
  if (index === -1) {
    return;
  }

  const [item] = pdfState.items.splice(index, 1);
  URL.revokeObjectURL(item.url);
  pdfState.lastBlob = null;
  pdfState.lastName = "";
  pdfResult.hidden = true;
  renderPdf();
}

function clearPdfWorkspace() {
  if (pdfState.busy || !pdfState.items.length) {
    return;
  }
  if (!window.confirm("Remove all images from the PDF?")) {
    return;
  }

  pdfState.items.forEach((item) => URL.revokeObjectURL(item.url));
  pdfState.items = [];
  pdfState.lastBlob = null;
  pdfState.lastName = "";
  pdfResult.hidden = true;
  renderPdf();
  toast("PDF workspace cleared");
}

async function generatePdf() {
  if (pdfState.busy || !pdfState.items.length) {
    return;
  }

  const total = pdfState.items.length;
  const snapshot = pdfState.items.slice();
  pdfState.busy = true;
  createPdf.classList.add("busy");
  createPdf.disabled = true;
  pdfResult.hidden = true;
  pdfStatus.textContent = "Preparing images…";
  pdfProgress.textContent = "Preparing";
  await new Promise((resolve) => window.setTimeout(resolve, 30));

  try {
    const pages = [];
    for (let index = 0; index < snapshot.length; index += 1) {
      pdfProgress.textContent = `Page ${index + 1} / ${total}`;
      pdfStatus.textContent = `Encoding page ${index + 1} of ${total}…`;
      await new Promise((resolve) => window.setTimeout(resolve, 16));
      pages.push(await rasterizeForPdf(snapshot[index].file, pdfState.quality / 100));
    }

    pdfProgress.textContent = "Assembling";
    pdfStatus.textContent = "Assembling your PDF…";
    await new Promise((resolve) => window.setTimeout(resolve, 16));

    const blob = buildPdf(pages, pdfState.pageSize);
    const name = `pixelpress-images-${dateStamp()}.pdf`;
    pdfState.lastBlob = blob;
    pdfState.lastName = name;
    downloadBlob(blob, name);

    pdfResult.hidden = false;
    pdfResultName.textContent = name;
    pdfResultMeta.textContent = `${pages.length} page${pages.length === 1 ? "" : "s"} · ${formatBytes(blob.size)}`;
    pdfStatus.textContent = "PDF created locally. Your download has started.";
    toast(`${pages.length}-page PDF created`);
  } catch (error) {
    pdfStatus.textContent = error && error.message
      ? error.message
      : "The PDF could not be created. Try smaller images.";
    toast("The PDF could not be created.", "error");
  } finally {
    pdfState.busy = false;
    createPdf.classList.remove("busy");
    pdfProgress.textContent = "";
    createPdf.disabled = pdfState.items.length === 0;
  }
}

function updatePdfQualityDisplay() {
  const percentage = ((Number(pdfQuality.value) - Number(pdfQuality.min)) / (Number(pdfQuality.max) - Number(pdfQuality.min))) * 100;
  pdfQuality.style.setProperty("--pct", `${percentage}%`);
  pdfQualityValue.textContent = `${pdfState.quality}%`;
}

function clampWidth(value) {
  return Math.max(64, Math.min(MAX_CANVAS_DIMENSION, value));
}

function applySizePreset() {
  const value = sizePreset.value;

  if (value === "custom") {
    state.settings.resizeMode = "custom";
    state.settings.resizeValue = state.settings.resizeValue || 3840;
    customWidth.value = String(state.settings.resizeValue);
    customWidthRow.hidden = false;
  } else if (value === "original") {
    state.settings.resizeMode = "original";
    state.settings.resizeValue = null;
    customWidthRow.hidden = true;
  } else {
    state.settings.resizeMode = "preset";
    state.settings.resizeValue = Number(value);
    customWidthRow.hidden = true;
  }

  markSettingsDirty();
}

function applyCustomWidth() {
  if (state.settings.resizeMode !== "custom") {
    return;
  }
  const parsed = Number.parseInt(customWidth.value, 10);
  const nextValue = Number.isFinite(parsed) ? clampWidth(parsed) : 3840;
  customWidth.value = String(nextValue);
  state.settings.resizeValue = nextValue;
  markSettingsDirty();
}

dropzone.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});

addMore.addEventListener("click", () => fileInput.click());
clearAll.addEventListener("click", clearWorkspace);
downloadAll.addEventListener("click", downloadEverything);
applySettings.addEventListener("click", requestRecompress);

document.querySelectorAll('input[name="format"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    if (!radio.checked) {
      return;
    }
    state.settings.format = radio.value;
    updateQualityDisplay();
    markSettingsDirty();
  });
});

quality.addEventListener("input", () => {
  state.settings.quality = Number(quality.value);
  qualityValue.textContent = `${state.settings.quality}%`;
  const percentage = ((Number(quality.value) - Number(quality.min)) / (Number(quality.max) - Number(quality.min))) * 100;
  quality.style.setProperty("--pct", `${percentage}%`);
  markSettingsDirty();
});

sizePreset.addEventListener("change", applySizePreset);
targetSize.addEventListener("change", () => {
  state.settings.targetSize = Number(targetSize.value) || 0;
  updateQualityDisplay();
  markSettingsDirty();
});

keepDimensions.addEventListener("change", () => {
  state.settings.keepDimensions = keepDimensions.checked;
  markSettingsDirty();
});
customWidth.addEventListener("change", applyCustomWidth);
customWidth.addEventListener("input", () => {
  const parsed = Number.parseInt(customWidth.value, 10);
  if (Number.isFinite(parsed) && parsed >= 64 && parsed <= MAX_CANVAS_DIMENSION) {
    state.settings.resizeValue = parsed;
    markSettingsDirty();
  }
});

pdfDropzone.addEventListener("click", () => {
  if (!pdfState.busy) {
    pdfInput.click();
  }
});

pdfInput.addEventListener("change", () => {
  addPdfFiles(pdfInput.files);
  pdfInput.value = "";
});

pdfAddMore.addEventListener("click", () => {
  if (!pdfState.busy) {
    pdfInput.click();
  }
});

pdfClear.addEventListener("click", clearPdfWorkspace);
createPdf.addEventListener("click", generatePdf);
setupDropZone(pdfList, addPdfFiles);

pdfThumbs.addEventListener("click", (event) => {
  const actionNode = event.target.closest("[data-pdf-action]");
  if (!actionNode) {
    return;
  }
  const thumb = actionNode.closest("[data-id]");
  if (thumb) {
    removePdfItem(thumb.dataset.id);
  }
});

pdfQuality.addEventListener("input", () => {
  pdfState.quality = Number(pdfQuality.value);
  updatePdfQualityDisplay();
  if (pdfState.lastBlob) {
    pdfState.lastBlob = null;
    pdfResult.hidden = true;
  }
});

document.querySelectorAll('input[name="pdfPage"]').forEach((radio) => {
  radio.addEventListener("change", () => {
    if (!radio.checked) {
      return;
    }
    pdfState.pageSize = radio.value;
    if (pdfState.lastBlob) {
      pdfState.lastBlob = null;
      pdfResult.hidden = true;
    }
    renderPdf();
  });
});

pdfDownloadAgain.addEventListener("click", () => {
  if (pdfState.lastBlob && pdfState.lastName) {
    downloadBlob(pdfState.lastBlob, pdfState.lastName);
  }
});

imageGrid.addEventListener("click", (event) => {
  const actionNode = event.target.closest("[data-action]");
  if (!actionNode) {
    return;
  }
  const card = actionNode.closest("[data-id]");
  if (!card) {
    return;
  }
  const item = state.items.find((entry) => entry.id === card.dataset.id);
  if (!item) {
    return;
  }
  const action = actionNode.dataset.action;
  if (action === "remove") {
    removeItem(item.id);
  } else if (action === "download") {
    downloadItem(item);
  } else if (action === "compare") {
    openCompare(item);
  } else if (action === "retry") {
    item.status = "queued";
    item.error = "";
    updateCard(item);
    scheduleProcessing();
  }
});

function hasDraggedFiles(event) {
  return Boolean(event.dataTransfer) && Array.from(event.dataTransfer.types).includes("Files");
}

function setupDropZone(zone, onFiles) {
  let depth = 0;

  zone.addEventListener("dragenter", (event) => {
    if (!hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    depth += 1;
    zone.classList.add("is-dragging");
  });

  zone.addEventListener("dragover", (event) => {
    if (!hasDraggedFiles(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });

  zone.addEventListener("dragleave", (event) => {
    if (!hasDraggedFiles(event)) {
      return;
    }
    depth = Math.max(0, depth - 1);
    if (depth === 0) {
      zone.classList.remove("is-dragging");
    }
  });

  zone.addEventListener("drop", (event) => {
    if (!event.dataTransfer || !event.dataTransfer.files.length) {
      return;
    }
    event.preventDefault();
    depth = 0;
    zone.classList.remove("is-dragging");
    onFiles(event.dataTransfer.files);
  });
}

setupDropZone(dropzone, addFiles);
setupDropZone(pdfDropzone, addPdfFiles);

document.addEventListener("dragover", (event) => {
  if (hasDraggedFiles(event)) {
    event.preventDefault();
  }
});

document.addEventListener("drop", (event) => {
  if (hasDraggedFiles(event)) {
    event.preventDefault();
  }
});

document.addEventListener("paste", (event) => {
  const files = Array.from(event.clipboardData ? event.clipboardData.files : []);
  if (!files.length) {
    return;
  }
  event.preventDefault();
  addFiles(files);
});

compareRange.addEventListener("input", () => setComparePosition(compareRange.value));
closeCompare.addEventListener("click", () => compareDialog.close());

compareDialog.addEventListener("click", (event) => {
  if (event.target === compareDialog) {
    compareDialog.close();
  }
});

compareDialog.addEventListener("close", () => {
  state.compareId = null;
  compareOriginal.removeAttribute("src");
  compareResult.removeAttribute("src");
});

let comparePointer = null;

function updateCompareFromPointer(event) {
  const rect = compareStage.getBoundingClientRect();
  if (!rect.width) {
    return;
  }
  const position = ((event.clientX - rect.left) / rect.width) * 100;
  setComparePosition(position);
}

compareStage.addEventListener("pointerdown", (event) => {
  comparePointer = event.pointerId;
  compareStage.setPointerCapture(event.pointerId);
  updateCompareFromPointer(event);
});

compareStage.addEventListener("pointermove", (event) => {
  if (comparePointer === event.pointerId) {
    updateCompareFromPointer(event);
  }
});

compareStage.addEventListener("pointerup", (event) => {
  if (comparePointer === event.pointerId) {
    comparePointer = null;
    compareStage.releasePointerCapture(event.pointerId);
  }
});

compareStage.addEventListener("pointercancel", () => {
  comparePointer = null;
});

year.textContent = String(new Date().getFullYear());
updateQualityDisplay();
updateApplyVisibility();
updateActions();
updatePdfQualityDisplay();
renderPdf();
setComparePosition(50);
