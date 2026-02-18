const fileInput = document.getElementById("file-input");
const modeSelect = document.getElementById("mode-select");
const widthInput = document.getElementById("out-width");
const heightInput = document.getElementById("out-height");
const autoFit4PtInput = document.getElementById("auto-fit-4pt");
const refSizeInput = document.getElementById("ref-size");
const refDistInput = document.getElementById("ref-dist");
const fourPointConfig = document.getElementById("four-point-config");
const ninePointConfig = document.getElementById("nine-point-config");
const orderList4 = document.getElementById("order-list-4pt");
const orderList9 = document.getElementById("order-list-9pt");
const clearButton = document.getElementById("clear-points");
const rectifyButton = document.getElementById("rectify");
const downloadButton = document.getElementById("download");
const statusEl = document.getElementById("status");
const metricsEl = document.getElementById("metrics");
const workflowStepsEl = document.getElementById("workflow-steps");
const cadToolbar = document.getElementById("cad-toolbar");
const panToggleButton = document.getElementById("pan-toggle");
const toolButtons = {
  calibration: document.getElementById("tool-calibration"),
  distance: document.getElementById("tool-distance"),
  "h-distance": document.getElementById("tool-h-distance"),
  "v-distance": document.getElementById("tool-v-distance"),
  angle: document.getElementById("tool-angle"),
  polyline: document.getElementById("tool-polyline"),
  whitmore: document.getElementById("tool-whitmore"),
};
const calibrationExpectedInput = document.getElementById("calibration-expected");
const scaleFactorInput = document.getElementById("scale-factor");
const finishPolylineButton = document.getElementById("finish-polyline");
const undoCadButton = document.getElementById("undo-cad");
const clearCadButton = document.getElementById("clear-cad");
const cadReadoutEl = document.getElementById("cad-readout");
const imageViewport = document.getElementById("image-viewport");
const activeViewTitleEl = document.getElementById("active-view-title");
const toggleViewButton = document.getElementById("toggle-view");
const activeZoomLevelEl = document.getElementById("active-zoom-level");
const resetActiveViewButton = document.getElementById("reset-active-view");
const snapToggleButton = document.getElementById("snap-toggle");

const sourceCanvas = document.getElementById("source-canvas");
const outputCanvas = document.getElementById("output-canvas");
const sourceCtx = sourceCanvas.getContext("2d");
const outputCtx = outputCanvas.getContext("2d");

const offscreen = document.createElement("canvas");
const offCtx = offscreen.getContext("2d", { willReadFrequently: true });

const state = {
  image: null,
  points: [],
  rendered: {
    x: 0,
    y: 0,
    width: sourceCanvas.width,
    height: sourceCanvas.height,
  },
  lastMetrics: null,
  rectifiedFrame: null,
  activeView: "source",
  zoom: {
    source: 1,
    output: 1,
    min: 0.25,
    max: 8,
  },
  cad: {
    tool: "calibration",
    pending: [],
    cursorCanvasPoint: null,
    cursorSnapped: false,
    hoverAnnotationIndex: null,
    dragAnnotationIndex: null,
    dragLabelDelta: null,
    suppressNextClick: false,
    annotations: [],
    scaleFactor: 1,
    calibrationExpected: 6,
    calibrationSamples: [],
    calibrationStats: null,
    calibrated: false,
    snapEnabled: true,
  },
  pan: {
    enabled: false,
    dragging: false,
    startX: 0,
    startY: 0,
    startLeft: 0,
    startTop: 0,
    moved: false,
  },
};

const POINT_LABELS_4 = ["Top", "Bottom", "Left", "Right"];
const POINT_LABELS_9 = [
  "Top",
  "Upper-mid",
  "Center",
  "Lower-mid",
  "Bottom",
  "Left",
  "Left-mid",
  "Right-mid",
  "Right",
];

function setStatus(message) {
  statusEl.textContent = message;
}

function setMetrics(value) {
  if (!value) {
    metricsEl.textContent = "(none)";
    return;
  }
  metricsEl.textContent = JSON.stringify(value, null, 2);
}

function setWorkflowSteps(steps) {
  workflowStepsEl.innerHTML = "";
  for (const step of steps) {
    const li = document.createElement("li");
    li.textContent = step;
    workflowStepsEl.appendChild(li);
  }
}

function setCadReadout() {
  const tool = state.cad.tool;
  const pending = state.cad.pending.length;
  const count = state.cad.annotations.length;
  const latest = state.cad.annotations[count - 1];
  const latestText = latest ? annotationLabel(latest) : "none";
  const sampleCount = state.cad.calibrationSamples.length;
  const sampleProgress = `${Math.min(sampleCount, 4)}/4`;
  const stats = state.cad.calibrationStats;
  cadReadoutEl.textContent = [
    `tool: ${tool}`,
    `pending points: ${pending}`,
    `annotations: ${count}`,
    `scale factor: ${state.cad.scaleFactor.toFixed(4)}`,
    `calibration samples: ${sampleProgress} (required)`,
    stats ? `calibration rmse: ${stats.rmseIn.toFixed(4)} in` : "calibration rmse: n/a",
    stats ? `calibration max err: ${stats.maxAbsIn.toFixed(4)} in` : "calibration max err: n/a",
    `latest: ${latestText}`,
  ].join("\n");
}

function updateWorkflowInstructions() {
  const steps = [];
  if (!state.image) {
    steps.push("1. Upload a photo.");
    steps.push("2. Choose mode (4-point or 9-point).");
    steps.push("3. Click control points in shown order.");
    steps.push("4. Click Rectify.");
    steps.push("5. Switch to Rectified and use CAD tools.");
    setWorkflowSteps(steps);
    return;
  }

  const need = requiredPoints();
  if (state.points.length < need) {
    const nextLabel = activeLabels()[state.points.length];
    steps.push(`1. Click control points in order (${state.points.length}/${need} set).`);
    steps.push(`2. Next point: ${nextLabel}.`);
    steps.push("3. Click Rectify when all points are selected.");
  } else {
    steps.push("1. Control points complete.");
    steps.push("2. Click Rectify.");
  }

  if (outputCanvas.dataset.ready === "true") {
    steps.push("3. Rectified image is ready; use Show Rectified.");
    if (!state.cad.calibrated) {
      steps.push("4. Calibration is mandatory: collect 4 known-length samples with Cal tool.");
      steps.push("5. After calibration is solved, other CAD tools are enabled.");
    } else {
      steps.push("4. Calibration solved. Use CAD tool buttons above the canvas.");
      steps.push("5. Click points on rectified image to measure.");
    }
  }

  setWorkflowSteps(steps);
}

function requiredPoints() {
  return modeSelect.value === "9pt" ? 9 : 4;
}

function activeLabels() {
  return modeSelect.value === "9pt" ? POINT_LABELS_9 : POINT_LABELS_4;
}

function clearOutputCanvas() {
  outputCtx.fillStyle = "#ffffff";
  outputCtx.fillRect(0, 0, outputCanvas.width, outputCanvas.height);
  state.outputBaseImageData = null;
  state.rectifiedFrame = null;
  applyCanvasZoom("output");
}

function updateModeUI() {
  const is9 = modeSelect.value === "9pt";
  fourPointConfig.classList.toggle("hidden", is9);
  orderList4.classList.toggle("hidden", is9);
  orderList9.classList.toggle("hidden", !is9);
}

function updateButtons() {
  const hasImage = Boolean(state.image);
  rectifyButton.disabled = !(hasImage && state.points.length === requiredPoints());
  downloadButton.disabled = outputCanvas.dataset.ready !== "true";
  toggleViewButton.disabled = outputCanvas.dataset.ready !== "true" && state.activeView === "source";
  const cadEnabled = outputCanvas.dataset.ready === "true";
  const nonCalEnabled = cadEnabled && state.cad.calibrated;
  toolButtons.calibration.disabled = !cadEnabled;
  toolButtons.distance.disabled = !nonCalEnabled;
  toolButtons["h-distance"].disabled = !nonCalEnabled;
  toolButtons["v-distance"].disabled = !nonCalEnabled;
  toolButtons.angle.disabled = !nonCalEnabled;
  toolButtons.polyline.disabled = !nonCalEnabled;
  calibrationExpectedInput.disabled = !cadEnabled;
  scaleFactorInput.disabled = true;
  finishPolylineButton.disabled = !cadEnabled;
  undoCadButton.disabled = !cadEnabled;
  clearCadButton.disabled = !cadEnabled;
}

function updateFourPointOutputInputs() {
  const disabled = autoFit4PtInput.checked;
  widthInput.disabled = disabled;
  heightInput.disabled = disabled;
}

function clampZoom(value) {
  return Math.max(state.zoom.min, Math.min(state.zoom.max, value));
}

function getActiveViewKind() {
  return state.activeView;
}

function updateActiveViewUI() {
  const showSource = state.activeView === "source";
  sourceCanvas.classList.toggle("hidden", !showSource);
  outputCanvas.classList.toggle("hidden", showSource);
  activeViewTitleEl.textContent = showSource ? "Source" : "Rectified";
  toggleViewButton.textContent = showSource ? "Show Rectified" : "Show Source";
  if (!showSource) {
    renderRectifiedWithCadOverlay();
  }
  applyCanvasZoom(getActiveViewKind());
  updateWorkflowInstructions();
}

function updateCadToolButtonsUI() {
  for (const [tool, button] of Object.entries(toolButtons)) {
    button.classList.toggle("active", state.cad.tool === tool);
  }
  panToggleButton.classList.toggle("active", state.pan.enabled);
  const cursor = state.pan.enabled ? (state.pan.dragging ? "grabbing" : "grab") : "crosshair";
  sourceCanvas.style.cursor = cursor;
  outputCanvas.style.cursor = cursor;
}

function restartCalibrationProcedure() {
  state.cad.pending = [];
  state.cad.cursorCanvasPoint = null;
  state.cad.cursorSnapped = false;
  state.cad.hoverAnnotationIndex = null;
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
  state.cad.suppressNextClick = false;
  state.cad.annotations = state.cad.annotations.filter((a) => a.type !== "calibration");
  state.cad.calibrationSamples = [];
  state.cad.calibrationStats = null;
  state.cad.calibrated = false;
  state.cad.tool = "calibration";
  updateCadToolButtonsUI();
  renderRectifiedWithCadOverlay();
  setCadReadout();
  updateButtons();
  updateWorkflowInstructions();
  setStatus("Calibration reset. Collect 4 new calibration samples.");
}

function updateSnapUI() {
  snapToggleButton.classList.toggle("active", state.cad.snapEnabled);
}

function togglePanMode() {
  state.pan.enabled = !state.pan.enabled;
  state.pan.dragging = false;
  state.pan.moved = false;
  updateCadToolButtonsUI();
  setStatus(state.pan.enabled ? "PAN enabled. Drag on image to pan." : "PAN disabled.");
}

function beginPanDrag(event) {
  if (!state.pan.enabled) {
    return false;
  }
  state.pan.dragging = true;
  state.pan.moved = false;
  state.pan.startX = event.clientX;
  state.pan.startY = event.clientY;
  state.pan.startLeft = imageViewport.scrollLeft;
  state.pan.startTop = imageViewport.scrollTop;
  updateCadToolButtonsUI();
  return true;
}

function handleGlobalMouseMove(event) {
  if (!state.pan.dragging) {
    return;
  }
  const dx = event.clientX - state.pan.startX;
  const dy = event.clientY - state.pan.startY;
  if (Math.abs(dx) + Math.abs(dy) > 2) {
    state.pan.moved = true;
  }
  imageViewport.scrollLeft = state.pan.startLeft - dx;
  imageViewport.scrollTop = state.pan.startTop - dy;
}

function endPanDrag() {
  if (!state.pan.dragging) {
    return;
  }
  state.pan.dragging = false;
  updateCadToolButtonsUI();
}

function getZoomContext(kind) {
  if (kind === "source") {
    return {
      canvas: sourceCanvas,
      viewport: imageViewport,
      label: activeZoomLevelEl,
      value: state.zoom.source,
    };
  }
  return {
    canvas: outputCanvas,
    viewport: imageViewport,
    label: activeZoomLevelEl,
    value: state.zoom.output,
  };
}

function applyCanvasZoom(kind) {
  const ctx = getZoomContext(kind);
  const zoom = ctx.value;
  const cssWidth = Math.max(1, Math.round(ctx.canvas.width * zoom));
  const cssHeight = Math.max(1, Math.round(ctx.canvas.height * zoom));
  ctx.canvas.style.width = `${cssWidth}px`;
  ctx.canvas.style.height = `${cssHeight}px`;
  ctx.label.textContent = `${Math.round(zoom * 100)}%`;
}

function setZoom(kind, zoomValue) {
  const zoom = clampZoom(zoomValue);
  if (kind === "source") {
    state.zoom.source = zoom;
  } else {
    state.zoom.output = zoom;
  }
  applyCanvasZoom(kind);
}

function zoomAt(kind, event, factor) {
  const ctx = getZoomContext(kind);
  const oldZoom = ctx.value;
  const newZoom = clampZoom(oldZoom * factor);
  if (Math.abs(newZoom - oldZoom) < 1e-12) {
    return;
  }

  const rect = ctx.viewport.getBoundingClientRect();
  const localX = event.clientX - rect.left;
  const localY = event.clientY - rect.top;
  const worldX = (ctx.viewport.scrollLeft + localX) / oldZoom;
  const worldY = (ctx.viewport.scrollTop + localY) / oldZoom;

  setZoom(kind, newZoom);

  ctx.viewport.scrollLeft = worldX * newZoom - localX;
  ctx.viewport.scrollTop = worldY * newZoom - localY;
}

function handleViewportWheel(kind, event) {
  event.preventDefault();
  const factor = Math.exp(-event.deltaY * 0.0018);
  zoomAt(kind, event, factor);
}

function resetView(kind) {
  setZoom(kind, 1);
  const ctx = getZoomContext(kind);
  ctx.viewport.scrollLeft = 0;
  ctx.viewport.scrollTop = 0;
}

function drawSource() {
  sourceCtx.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);
  sourceCtx.fillStyle = "#ffffff";
  sourceCtx.fillRect(0, 0, sourceCanvas.width, sourceCanvas.height);

  if (!state.image) {
    sourceCtx.fillStyle = "#6a7d7a";
    sourceCtx.font = "18px IBM Plex Sans, Trebuchet MS, sans-serif";
    sourceCtx.fillText("Upload an image", 24, 40);
    return;
  }

  const iw = state.image.width;
  const ih = state.image.height;
  const scale = Math.min(sourceCanvas.width / iw, sourceCanvas.height / ih);
  const drawW = Math.round(iw * scale);
  const drawH = Math.round(ih * scale);
  const drawX = Math.round((sourceCanvas.width - drawW) / 2);
  const drawY = Math.round((sourceCanvas.height - drawH) / 2);

  state.rendered = { x: drawX, y: drawY, width: drawW, height: drawH };
  sourceCtx.drawImage(state.image, drawX, drawY, drawW, drawH);

  sourceCtx.lineWidth = 2;
  sourceCtx.strokeStyle = "#14656a";
  sourceCtx.fillStyle = "#0f4347";
  sourceCtx.font = "13px IBM Plex Sans, Trebuchet MS, sans-serif";

  const labels = activeLabels();
  for (let i = 0; i < state.points.length; i += 1) {
    const p = state.points[i];
    const view = imageToView(p.x, p.y);
    sourceCtx.beginPath();
    sourceCtx.arc(view.x, view.y, 5, 0, Math.PI * 2);
    sourceCtx.fill();

    sourceCtx.fillStyle = "#0b2b2e";
    sourceCtx.fillText(`${i + 1} ${labels[i] || ""}`.trim(), view.x + 8, view.y - 8);
    sourceCtx.fillStyle = "#0f4347";

    if (i > 0) {
      const prev = imageToView(state.points[i - 1].x, state.points[i - 1].y);
      sourceCtx.beginPath();
      sourceCtx.moveTo(prev.x, prev.y);
      sourceCtx.lineTo(view.x, view.y);
      sourceCtx.stroke();
    }
  }

  if (modeSelect.value === "4pt" && state.points.length === 4) {
    const top = imageToView(state.points[0].x, state.points[0].y);
    const bottom = imageToView(state.points[1].x, state.points[1].y);
    const left = imageToView(state.points[2].x, state.points[2].y);
    const right = imageToView(state.points[3].x, state.points[3].y);
    sourceCtx.beginPath();
    sourceCtx.moveTo(top.x, top.y);
    sourceCtx.lineTo(bottom.x, bottom.y);
    sourceCtx.moveTo(left.x, left.y);
    sourceCtx.lineTo(right.x, right.y);
    sourceCtx.stroke();
  }
}

function viewToImage(vx, vy) {
  const r = state.rendered;
  if (
    !state.image ||
    vx < r.x ||
    vy < r.y ||
    vx > r.x + r.width ||
    vy > r.y + r.height
  ) {
    return null;
  }

  const x = ((vx - r.x) / r.width) * state.image.width;
  const y = ((vy - r.y) / r.height) * state.image.height;
  return { x, y };
}

function imageToView(ix, iy) {
  const r = state.rendered;
  return {
    x: r.x + (ix / state.image.width) * r.width,
    y: r.y + (iy / state.image.height) * r.height,
  };
}

function readFileAsImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Image load failed."));
    };
    image.src = url;
  });
}

function isValidDimension(value) {
  return Number.isFinite(value) && value >= 100 && value <= 4000;
}

function buildA(fromPoints, toPoints) {
  const A = [];
  for (let i = 0; i < fromPoints.length; i += 1) {
    const x = fromPoints[i].x;
    const y = fromPoints[i].y;
    const u = toPoints[i].x;
    const v = toPoints[i].y;

    A.push([0, 0, 0, -x, -y, -1, v * x, v * y, v]);
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, -u]);
  }
  return A;
}

function identity(n) {
  return Array.from({ length: n }, (_, i) => {
    const row = Array(n).fill(0);
    row[i] = 1;
    return row;
  });
}

function transpose(A) {
  const rows = A.length;
  const cols = A[0].length;
  const T = Array.from({ length: cols }, () => Array(rows).fill(0));
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      T[c][r] = A[r][c];
    }
  }
  return T;
}

function multiply(A, B) {
  const rows = A.length;
  const cols = B[0].length;
  const inner = B.length;
  const C = Array.from({ length: rows }, () => Array(cols).fill(0));

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let sum = 0;
      for (let k = 0; k < inner; k += 1) {
        sum += A[r][k] * B[k][c];
      }
      C[r][c] = sum;
    }
  }
  return C;
}

function multiplyMatrixVector(A, v) {
  return A.map((row) => row.reduce((sum, value, idx) => sum + value * v[idx], 0));
}

function invert3x3(M) {
  const [a, b, c] = M[0];
  const [d, e, f] = M[1];
  const [g, h, i] = M[2];

  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;

  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) {
    throw new Error("Matrix is singular.");
  }

  const invDet = 1 / det;
  return [
    [A * invDet, D * invDet, G * invDet],
    [B * invDet, E * invDet, H * invDet],
    [C * invDet, F * invDet, I * invDet],
  ];
}

function normalizePoints(points) {
  let cx = 0;
  let cy = 0;
  for (const p of points) {
    cx += p.x;
    cy += p.y;
  }
  cx /= points.length;
  cy /= points.length;

  let meanDist = 0;
  for (const p of points) {
    meanDist += Math.hypot(p.x - cx, p.y - cy);
  }
  meanDist /= points.length;

  const scale = meanDist > 1e-12 ? Math.SQRT2 / meanDist : 1;
  const T = [
    [scale, 0, -scale * cx],
    [0, scale, -scale * cy],
    [0, 0, 1],
  ];

  const normalized = points.map((p) => ({
    x: scale * (p.x - cx),
    y: scale * (p.y - cy),
  }));

  return { points: normalized, T };
}

function smallestEigenvectorSymmetric(M) {
  const n = M.length;
  const A = M.map((row) => row.slice());
  const V = identity(n);

  for (let iter = 0; iter < 120; iter += 1) {
    let p = 0;
    let q = 1;
    let max = Math.abs(A[p][q]);

    for (let r = 0; r < n; r += 1) {
      for (let c = r + 1; c < n; c += 1) {
        const value = Math.abs(A[r][c]);
        if (value > max) {
          max = value;
          p = r;
          q = c;
        }
      }
    }

    if (max < 1e-10) {
      break;
    }

    const app = A[p][p];
    const aqq = A[q][q];
    const apq = A[p][q];

    const tau = (aqq - app) / (2 * apq);
    const t = Math.sign(tau) / (Math.abs(tau) + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    for (let k = 0; k < n; k += 1) {
      if (k !== p && k !== q) {
        const aik = A[k][p];
        const akq = A[k][q];
        A[k][p] = c * aik - s * akq;
        A[p][k] = A[k][p];
        A[k][q] = s * aik + c * akq;
        A[q][k] = A[k][q];
      }
    }

    A[p][p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    A[q][q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    A[p][q] = 0;
    A[q][p] = 0;

    for (let k = 0; k < n; k += 1) {
      const vip = V[k][p];
      const viq = V[k][q];
      V[k][p] = c * vip - s * viq;
      V[k][q] = s * vip + c * viq;
    }
  }

  const eigenvalues = Array.from({ length: n }, (_, i) => A[i][i]);
  let minIndex = 0;
  for (let i = 1; i < n; i += 1) {
    if (eigenvalues[i] < eigenvalues[minIndex]) {
      minIndex = i;
    }
  }

  const vector = Array.from({ length: n }, (_, r) => V[r][minIndex]);
  const norm = Math.hypot(...vector);
  if (norm < 1e-12) {
    throw new Error("Failed to compute homography vector.");
  }
  return vector.map((v) => v / norm);
}

function solveHomography(fromPoints, toPoints) {
  if (fromPoints.length < 4 || toPoints.length < 4 || fromPoints.length !== toPoints.length) {
    throw new Error("Need at least 4 point pairs.");
  }

  const fromNorm = normalizePoints(fromPoints);
  const toNorm = normalizePoints(toPoints);
  const A = buildA(fromNorm.points, toNorm.points);
  const At = transpose(A);
  const AtA = multiply(At, A);
  const h = smallestEigenvectorSymmetric(AtA);

  const Hn = [
    [h[0], h[1], h[2]],
    [h[3], h[4], h[5]],
    [h[6], h[7], h[8]],
  ];

  const toInv = invert3x3(toNorm.T);
  let H = multiply(toInv, multiply(Hn, fromNorm.T));

  if (Math.abs(H[2][2]) < 1e-12) {
    throw new Error("Homography normalization failed.");
  }

  const scale = 1 / H[2][2];
  return H.map((row) => row.map((v) => v * scale));
}

function project(H, x, y) {
  const p = multiplyMatrixVector(H, [x, y, 1]);
  if (Math.abs(p[2]) < 1e-12) {
    return null;
  }
  return { x: p[0] / p[2], y: p[1] / p[2] };
}

function warpImageNearest(srcImageData, srcW, srcH, outW, outH, mapToSrc) {
  const out = outputCtx.createImageData(outW, outH);
  const src = srcImageData.data;
  const dst = out.data;

  for (let y = 0; y < outH; y += 1) {
    for (let x = 0; x < outW; x += 1) {
      const srcPoint = mapToSrc(x, y);
      const dstIndex = (y * outW + x) * 4;

      if (!srcPoint) {
        dst[dstIndex] = 255;
        dst[dstIndex + 1] = 255;
        dst[dstIndex + 2] = 255;
        dst[dstIndex + 3] = 255;
        continue;
      }

      const sx = Math.round(srcPoint.x);
      const sy = Math.round(srcPoint.y);

      if (sx >= 0 && sx < srcW && sy >= 0 && sy < srcH) {
        const srcIndex = (sy * srcW + sx) * 4;
        dst[dstIndex] = src[srcIndex];
        dst[dstIndex + 1] = src[srcIndex + 1];
        dst[dstIndex + 2] = src[srcIndex + 2];
        dst[dstIndex + 3] = 255;
      } else {
        dst[dstIndex] = 255;
        dst[dstIndex + 1] = 255;
        dst[dstIndex + 2] = 255;
        dst[dstIndex + 3] = 255;
      }
    }
  }

  return out;
}

function getWorldPointsFromCrossLayout(refSize, offsetCorrect) {
  const half = (refSize / 2) * offsetCorrect;
  const quarter = (refSize / 4) * offsetCorrect;

  return [
    { x: 0, y: half },
    { x: 0, y: quarter },
    { x: 0, y: 0 },
    { x: 0, y: -quarter },
    { x: 0, y: -half },
    { x: -half, y: 0 },
    { x: -quarter, y: 0 },
    { x: quarter, y: 0 },
    { x: half, y: 0 },
  ];
}

function computeNinePointMetrics(worldPoints, imagePoints, HworldToImage) {
  const invH = invert3x3(HworldToImage);
  const diffs = [];
  const xdiff = [];
  const ydiff = [];

  for (let j = 0; j < imagePoints.length; j += 1) {
    const uv = imagePoints[j];
    const xy = project(invH, uv.x, uv.y);
    if (!xy) {
      throw new Error("Invalid transformed point while computing errors.");
    }

    const dx = worldPoints[j].x - xy.x;
    const dy = worldPoints[j].y - xy.y;
    xdiff.push(dx);
    ydiff.push(dy);
    diffs.push(Math.hypot(dx, dy));
  }

  let sqTotalDiff = 0;
  for (const d of diffs) {
    sqTotalDiff += d * d;
  }
  const mean = diffs.reduce((sum, d) => sum + d, 0) / diffs.length;

  let sqTotalDev = 0;
  for (const d of diffs) {
    const dev = d - mean;
    sqTotalDev += dev * dev;
  }

  const rmse = Math.sqrt(sqTotalDiff / diffs.length);
  const sigma_e = Math.sqrt(sqTotalDev / diffs.length);

  return { rmse, sigma_e, xdiff, ydiff, diffs };
}

function computePixelScale(refSize, offsetCorrect, imagePoints) {
  const verticalSpanPx = Math.hypot(
    imagePoints[4].x - imagePoints[0].x,
    imagePoints[4].y - imagePoints[0].y
  );
  const horizontalSpanPx = Math.hypot(
    imagePoints[8].x - imagePoints[5].x,
    imagePoints[8].y - imagePoints[5].y
  );
  const longest = Math.max(verticalSpanPx, horizontalSpanPx);
  if (longest < 1e-12) {
    throw new Error("Control points are degenerate. Re-select 9 control points.");
  }
  return Math.max((refSize * offsetCorrect) / longest, 0.04);
}

function computePixelScaleFourPoint(refSize, offsetCorrect, imagePoints) {
  const verticalSpanPx = Math.hypot(
    imagePoints[1].x - imagePoints[0].x,
    imagePoints[1].y - imagePoints[0].y
  );
  const horizontalSpanPx = Math.hypot(
    imagePoints[3].x - imagePoints[2].x,
    imagePoints[3].y - imagePoints[2].y
  );
  const longest = Math.max(verticalSpanPx, horizontalSpanPx);
  if (longest < 1e-12) {
    throw new Error("Control points are degenerate. Re-select 4 control points.");
  }
  return Math.max((refSize * offsetCorrect) / longest, 0.04);
}

function computeMatlabBounds(imageWidth, imageHeight, HworldToImage, pixel) {
  const invH = invert3x3(HworldToImage);
  const corners = [
    project(invH, 0, 0),
    project(invH, 0, imageHeight),
    project(invH, imageWidth, 0),
    project(invH, imageWidth, imageHeight),
  ];

  if (corners.some((c) => !c)) {
    throw new Error("Failed to project image corners.");
  }

  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);

  const xmax = Math.min(Math.max(...xs), 1250 * pixel);
  const xmin = Math.max(Math.min(...xs), -1250 * pixel);
  const ymax = Math.min(Math.max(...ys), 1250 * pixel);
  const ymin = Math.max(Math.min(...ys), -1250 * pixel);

  if (xmax <= xmin || ymax <= ymin) {
    throw new Error("Invalid bounds from homography.");
  }

  return { xmin, xmax, ymin, ymax };
}

function computeBoundsFromInverseHomography(imageWidth, imageHeight, HworldToImage) {
  const invH = invert3x3(HworldToImage);
  const corners = [
    project(invH, 0, 0),
    project(invH, 0, imageHeight),
    project(invH, imageWidth, 0),
    project(invH, imageWidth, imageHeight),
  ];

  if (corners.some((c) => !c)) {
    throw new Error("Failed to project image corners.");
  }

  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const xmin = Math.min(...xs);
  const xmax = Math.max(...xs);
  const ymin = Math.min(...ys);
  const ymax = Math.max(...ys);

  if (xmax <= xmin || ymax <= ymin) {
    throw new Error("Invalid bounds from homography.");
  }

  return { xmin, xmax, ymin, ymax };
}

function computeAutoOutputSize(bounds) {
  const worldW = bounds.xmax - bounds.xmin;
  const worldH = bounds.ymax - bounds.ymin;
  const aspect = worldW / worldH;

  const maxW = Math.min(1600, Math.max(480, Math.floor(window.innerWidth * 0.55)));
  const maxH = Math.min(1200, Math.max(360, Math.floor(window.innerHeight * 0.68)));

  let outW = maxW;
  let outH = Math.round(outW / aspect);
  if (outH > maxH) {
    outH = maxH;
    outW = Math.round(outH * aspect);
  }

  outW = Math.max(100, Math.min(2500, outW));
  outH = Math.max(100, Math.min(2500, outH));
  return { outW, outH };
}

function rectifiedCanvasToWorld(px, py) {
  if (!state.rectifiedFrame) {
    return null;
  }
  const { bounds, width, height } = state.rectifiedFrame;
  const spanX = bounds.xmax - bounds.xmin;
  const spanY = bounds.ymax - bounds.ymin;
  const wx = bounds.xmin + (px / Math.max(width - 1, 1)) * spanX;
  const wy = bounds.ymax - (py / Math.max(height - 1, 1)) * spanY;
  return { x: wx, y: wy };
}

function worldToRectifiedCanvas(wx, wy) {
  if (!state.rectifiedFrame) {
    return null;
  }
  const { bounds, width, height } = state.rectifiedFrame;
  const spanX = bounds.xmax - bounds.xmin;
  const spanY = bounds.ymax - bounds.ymin;
  const x = ((wx - bounds.xmin) / spanX) * Math.max(width - 1, 1);
  const y = ((bounds.ymax - wy) / spanY) * Math.max(height - 1, 1);
  return { x, y };
}

function distanceInches(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function angleDegrees(a, b, c) {
  const v1 = { x: a.x - b.x, y: a.y - b.y };
  const v2 = { x: c.x - b.x, y: c.y - b.y };
  const n1 = Math.hypot(v1.x, v1.y);
  const n2 = Math.hypot(v2.x, v2.y);
  if (n1 < 1e-9 || n2 < 1e-9) {
    return 0;
  }
  const cos = Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (n1 * n2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function scaled(value) {
  return value * state.cad.scaleFactor;
}

function median(values) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function applyCalibrationFromSamples() {
  if (state.cad.calibrationSamples.length < 4) {
    state.cad.calibrationStats = null;
    state.cad.calibrated = false;
    return false;
  }
  const expected = state.cad.calibrationExpected;
  const samples = state.cad.calibrationSamples.slice(-4);
  const factors = samples.map((raw) => expected / raw);
  const factor = median(factors);
  state.cad.scaleFactor = factor;
  scaleFactorInput.value = factor.toFixed(6);

  const errors = samples.map((raw) => raw * factor - expected);
  const sq = errors.reduce((sum, e) => sum + e * e, 0);
  const rmseIn = Math.sqrt(sq / errors.length);
  const maxAbsIn = Math.max(...errors.map((e) => Math.abs(e)));
  state.cad.calibrationStats = { rmseIn, maxAbsIn, factor, samples: samples.length };
  state.cad.calibrated = true;
  return true;
}

function makeAnnotation(type, points) {
  if (type === "distance") {
    const raw = distanceInches(points[0], points[1]);
    return { type, points, raw };
  }
  if (type === "h-distance") {
    const raw = Math.abs(points[1].x - points[0].x);
    return { type, points, raw };
  }
  if (type === "v-distance") {
    const raw = Math.abs(points[1].y - points[0].y);
    return { type, points, raw };
  }
  if (type === "angle") {
    const raw = angleDegrees(points[0], points[1], points[2]);
    return { type, points, raw };
  }
  if (type === "polyline") {
    let raw = 0;
    for (let i = 1; i < points.length; i += 1) {
      raw += distanceInches(points[i - 1], points[i]);
    }
    return { type, points, raw };
  }
  if (type === "calibration") {
    const raw = distanceInches(points[0], points[1]);
    return { type, points, raw };
  }
  return null;
}

function annotationLabel(annotation) {
  if (annotation.type === "whitmore-helper") {
    return "";
  }
  if (annotation.type === "angle") {
    return `${annotation.raw.toFixed(2)} deg`;
  }
  if (annotation.type === "h-distance") {
    return `H ${scaled(annotation.raw).toFixed(3)} in`;
  }
  if (annotation.type === "v-distance") {
    return `V ${scaled(annotation.raw).toFixed(3)} in`;
  }
  if (annotation.type === "polyline") {
    return `PL ${scaled(annotation.raw).toFixed(3)} in`;
  }
  if (annotation.type === "calibration") {
    const idx = annotation.sampleIndex ? `#${annotation.sampleIndex} ` : "";
    return `${idx}Cal ${scaled(annotation.raw).toFixed(3)} in`;
  }
  return `${scaled(annotation.raw).toFixed(3)} in`;
}

function getPolylineMidpointCanvas(pts) {
  if (pts.length <= 1) {
    return pts[0];
  }
  const segLens = [];
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const len = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segLens.push(len);
    total += len;
  }
  if (total < 1e-9) {
    return pts[Math.floor(pts.length / 2)];
  }
  let target = total / 2;
  for (let i = 1; i < pts.length; i += 1) {
    const len = segLens[i - 1];
    if (target <= len) {
      const t = target / len;
      return {
        x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x),
        y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y),
      };
    }
    target -= len;
  }
  return pts[pts.length - 1];
}

function getAnnotationLabelAnchor(annotation, pts) {
  if (annotation.type === "angle") {
    return { x: pts[1].x, y: pts[1].y };
  }
  if (annotation.type === "polyline") {
    return getPolylineMidpointCanvas(pts);
  }
  return {
    x: (pts[0].x + pts[1].x) / 2,
    y: (pts[0].y + pts[1].y) / 2,
  };
}

function getLabelOffset(annotation) {
  return annotation.labelOffset || { x: 8, y: -8 };
}

function drawAnnotation(annotation, index) {
  annotation.labelBox = null;
  if (annotation.type === "whitmore-helper") {
    const lines = annotation.lines || [];
    outputCtx.save();
    outputCtx.strokeStyle = "#88d8ff";
    outputCtx.fillStyle = "#88d8ff";
    outputCtx.lineWidth = 1.2;
    outputCtx.setLineDash([4, 4]);
    for (const line of lines) {
      const a = worldToRectifiedCanvas(line.a.x, line.a.y);
      const b = worldToRectifiedCanvas(line.b.x, line.b.y);
      if (!a || !b) {
        continue;
      }
      outputCtx.beginPath();
      outputCtx.moveTo(a.x, a.y);
      outputCtx.lineTo(b.x, b.y);
      outputCtx.stroke();
    }
    outputCtx.setLineDash([]);
    const p5 = worldToRectifiedCanvas(annotation.points[4].x, annotation.points[4].y);
    const p6 = worldToRectifiedCanvas(annotation.points[5].x, annotation.points[5].y);
    if (p5) {
      outputCtx.beginPath();
      outputCtx.arc(p5.x, p5.y, 4, 0, Math.PI * 2);
      outputCtx.stroke();
      outputCtx.fillText("5", p5.x + 6, p5.y - 6);
    }
    if (p6) {
      outputCtx.beginPath();
      outputCtx.arc(p6.x, p6.y, 4, 0, Math.PI * 2);
      outputCtx.stroke();
      outputCtx.fillText("6", p6.x + 6, p6.y - 6);
    }
    outputCtx.restore();
    return;
  }
  if (annotation.type === "calibration" && state.cad.calibrated) {
    return;
  }
  const pts = annotation.points.map((p) => worldToRectifiedCanvas(p.x, p.y));
  if (pts.some((p) => !p)) {
    return;
  }

  outputCtx.save();
  outputCtx.lineWidth = 2;
  outputCtx.strokeStyle = "#ffd400";
  outputCtx.fillStyle = "#ffe44d";
  outputCtx.font = "12px IBM Plex Sans, sans-serif";

  if (annotation.type === "h-distance") {
    const y = (pts[0].y + pts[1].y) / 2;
    outputCtx.beginPath();
    outputCtx.moveTo(pts[0].x, y);
    outputCtx.lineTo(pts[1].x, y);
    outputCtx.stroke();
  } else if (annotation.type === "v-distance") {
    const x = (pts[0].x + pts[1].x) / 2;
    outputCtx.beginPath();
    outputCtx.moveTo(x, pts[0].y);
    outputCtx.lineTo(x, pts[1].y);
    outputCtx.stroke();
  } else {
    outputCtx.beginPath();
    outputCtx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) {
      outputCtx.lineTo(pts[i].x, pts[i].y);
    }
    outputCtx.stroke();
  }

  for (const p of pts) {
    outputCtx.beginPath();
    outputCtx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    outputCtx.fill();
  }

  const label = annotationLabel(annotation);
  const anchor = getAnnotationLabelAnchor(annotation, pts);
  const offset = getLabelOffset(annotation);
  const lx = anchor.x + offset.x;
  const ly = anchor.y + offset.y;
  outputCtx.fillText(label, lx, ly);
  const metrics = outputCtx.measureText(label);
  const ascent = metrics.actualBoundingBoxAscent || 9;
  const descent = metrics.actualBoundingBoxDescent || 3;
  const box = {
    x: lx - 3,
    y: ly - ascent - 2,
    w: metrics.width + 6,
    h: ascent + descent + 4,
  };
  annotation.labelBox = box;
  const hovered = state.cad.hoverAnnotationIndex === index || state.cad.dragAnnotationIndex === index;
  if (hovered) {
    outputCtx.strokeStyle = "#ffffff";
    outputCtx.lineWidth = 1;
    outputCtx.strokeRect(box.x, box.y, box.w, box.h);
  }
  outputCtx.restore();
}

function renderRectifiedWithCadOverlay() {
  if (!state.outputBaseImageData || !state.rectifiedFrame) {
    return;
  }
  outputCtx.putImageData(state.outputBaseImageData, 0, 0);
  for (let i = 0; i < state.cad.annotations.length; i += 1) {
    drawAnnotation(state.cad.annotations[i], i);
  }
  if (state.cad.pending.length > 0) {
    const pts = state.cad.pending.map((p) => worldToRectifiedCanvas(p.x, p.y)).filter(Boolean);
    outputCtx.save();
    outputCtx.strokeStyle = "#ffd400";
    outputCtx.fillStyle = "#ffd400";
    outputCtx.lineWidth = 2;
    outputCtx.setLineDash([5, 4]);
    outputCtx.beginPath();
    outputCtx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) {
      outputCtx.lineTo(pts[i].x, pts[i].y);
    }
    outputCtx.stroke();
    outputCtx.setLineDash([]);
    for (const p of pts) {
      outputCtx.beginPath();
      outputCtx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      outputCtx.fill();
    }
    outputCtx.restore();
  }
  if (state.cad.pending.length > 0 && state.cad.cursorCanvasPoint) {
    const pts = state.cad.pending.map((p) => worldToRectifiedCanvas(p.x, p.y)).filter(Boolean);
    const last = pts[pts.length - 1];
    const cursor = state.cad.cursorCanvasPoint;
    outputCtx.save();
    outputCtx.strokeStyle = "#fff3a6";
    outputCtx.lineWidth = 1.5;
    outputCtx.setLineDash([6, 4]);
    outputCtx.beginPath();
    outputCtx.moveTo(last.x, last.y);
    outputCtx.lineTo(cursor.x, cursor.y);
    outputCtx.stroke();
    outputCtx.setLineDash([]);
    outputCtx.restore();
  }
  if (state.cad.cursorCanvasPoint && state.cad.cursorSnapped) {
    const cursor = state.cad.cursorCanvasPoint;
    outputCtx.save();
    outputCtx.strokeStyle = "#fff3a6";
    outputCtx.lineWidth = 2;
    outputCtx.beginPath();
    outputCtx.arc(cursor.x, cursor.y, 8, 0, Math.PI * 2);
    outputCtx.stroke();
    outputCtx.restore();
  }
}

function findAnnotationLabelAtCanvasPoint(canvasPoint) {
  for (let i = state.cad.annotations.length - 1; i >= 0; i -= 1) {
    const box = state.cad.annotations[i].labelBox;
    if (!box) {
      continue;
    }
    if (
      canvasPoint.x >= box.x &&
      canvasPoint.x <= box.x + box.w &&
      canvasPoint.y >= box.y &&
      canvasPoint.y <= box.y + box.h
    ) {
      return i;
    }
  }
  return null;
}

function getAnnotationLabelCanvasPosition(annotation) {
  const pts = annotation.points.map((p) => worldToRectifiedCanvas(p.x, p.y));
  if (pts.some((p) => !p)) {
    return null;
  }
  const anchor = getAnnotationLabelAnchor(annotation, pts);
  const offset = getLabelOffset(annotation);
  return { x: anchor.x + offset.x, y: anchor.y + offset.y, anchor };
}

function resetCadState() {
  state.cad.pending = [];
  state.cad.cursorCanvasPoint = null;
  state.cad.cursorSnapped = false;
  state.cad.hoverAnnotationIndex = null;
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
  state.cad.suppressNextClick = false;
  state.cad.annotations = [];
  state.cad.scaleFactor = 1;
  state.cad.calibrationSamples = [];
  state.cad.calibrationStats = null;
  state.cad.calibrated = false;
  state.cad.tool = "calibration";
  scaleFactorInput.value = "1";
  updateCadToolButtonsUI();
  setCadReadout();
}

function expectedPointsForTool(tool) {
  if (tool === "angle") {
    return 3;
  }
  if (tool === "whitmore") {
    return 4;
  }
  if (tool === "polyline") {
    return Infinity;
  }
  return 2;
}

function rotateVector(v, deg) {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}

function normalizeVector(v) {
  const n = Math.hypot(v.x, v.y);
  if (n < 1e-9) {
    throw new Error("Whitmore construction has degenerate input points.");
  }
  return { x: v.x / n, y: v.y / n };
}

function cross2(a, b) {
  return a.x * b.y - a.y * b.x;
}

function lineIntersection(p, r, q, s) {
  const den = cross2(r, s);
  if (Math.abs(den) < 1e-9) {
    throw new Error("Whitmore lines are nearly parallel; re-pick points.");
  }
  const qp = { x: q.x - p.x, y: q.y - p.y };
  const t = cross2(qp, s) / den;
  return { x: p.x + t * r.x, y: p.y + t * r.y };
}

function buildWhitmoreAnnotations(points) {
  const [p1, p2, p3, p4] = points;
  const dirA = normalizeVector({ x: p3.x - p1.x, y: p3.y - p1.y });
  const dirB = normalizeVector({ x: p4.x - p2.x, y: p4.y - p2.y });
  const dirH = normalizeVector({ x: p4.x - p3.x, y: p4.y - p3.y });
  const dirC = rotateVector(dirA, -30);
  const dirD = rotateVector(dirB, 30);

  const p5 = lineIntersection(p1, dirC, p3, dirH);
  const p6 = lineIntersection(p2, dirD, p3, dirH);

  const helper = {
    type: "whitmore-helper",
    points: [p1, p2, p3, p4, p5, p6],
    lines: [
      { a: p1, b: p3, name: "A" },
      { a: p2, b: p4, name: "B" },
      { a: p3, b: p4, name: "H" },
      { a: p1, b: p5, name: "C" },
      { a: p2, b: p6, name: "D" },
    ],
  };

  const seg1 = { type: "distance", points: [p1, p5], source: "whitmore" };
  const seg2 = { type: "distance", points: [p2, p6], source: "whitmore" };
  const seg3 = { type: "distance", points: [p5, p6], source: "whitmore" };
  seg1.raw = distanceInches(seg1.points[0], seg1.points[1]);
  seg2.raw = distanceInches(seg2.points[0], seg2.points[1]);
  seg3.raw = distanceInches(seg3.points[0], seg3.points[1]);

  return { helper, segments: [seg1, seg2, seg3] };
}

function getCadSnapCandidatesCanvas() {
  const candidates = [];
  for (const annotation of state.cad.annotations) {
    for (const p of annotation.points) {
      const cv = worldToRectifiedCanvas(p.x, p.y);
      if (cv) {
        candidates.push(cv);
      }
    }
  }
  for (const p of state.cad.pending) {
    const cv = worldToRectifiedCanvas(p.x, p.y);
    if (cv) {
      candidates.push(cv);
    }
  }
  return candidates;
}

function snapRectifiedCanvasPoint(canvasPoint) {
  if (!state.cad.snapEnabled) {
    return { point: canvasPoint, snapped: false };
  }
  const SNAP_THRESHOLD_PX = 12;
  const candidates = getCadSnapCandidatesCanvas();
  let best = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    const dist = Math.hypot(canvasPoint.x - c.x, canvasPoint.y - c.y);
    if (dist <= SNAP_THRESHOLD_PX && dist < bestDist) {
      best = c;
      bestDist = dist;
    }
  }
  return best
    ? { point: { x: best.x, y: best.y }, snapped: true }
    : { point: canvasPoint, snapped: false };
}

function recomputeCalibrationFromAnnotations() {
  state.cad.calibrationSamples = state.cad.annotations
    .filter((a) => a.type === "calibration")
    .map((a) => a.raw);
  for (let i = 0; i < state.cad.annotations.length; i += 1) {
    if (state.cad.annotations[i].type === "calibration") {
      const index = state.cad.annotations.slice(0, i + 1).filter((a) => a.type === "calibration").length;
      state.cad.annotations[i].sampleIndex = index;
    }
  }
  applyCalibrationFromSamples();
  if (!state.cad.calibrated) {
    state.cad.tool = "calibration";
    updateCadToolButtonsUI();
  }
}

function getCanvasPoint(event, canvas) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (event.clientX - rect.left) * scaleX,
    y: (event.clientY - rect.top) * scaleY,
  };
}

function handleCanvasClick(event) {
  if (state.pan.enabled) {
    return;
  }
  if (state.activeView !== "source") {
    setStatus("Switch to Source view to pick control points.");
    return;
  }

  if (!state.image) {
    return;
  }

  const canvasPoint = getCanvasPoint(event, sourceCanvas);
  const vx = canvasPoint.x;
  const vy = canvasPoint.y;
  const imagePoint = viewToImage(vx, vy);
  if (!imagePoint) {
    setStatus("Click inside the image area.");
    return;
  }

  const need = requiredPoints();
  if (state.points.length < need) {
    state.points.push(imagePoint);
  } else {
    state.points = [imagePoint];
    outputCanvas.dataset.ready = "false";
    state.lastMetrics = null;
    setMetrics(null);
  }

  drawSource();
  updateButtons();

  const labels = activeLabels();
  if (state.points.length < need) {
    setStatus(`Point ${state.points.length}/${need} selected. Next: ${labels[state.points.length]}.`);
  } else {
    setStatus(`${need} points selected. Click Rectify.`);
  }
  updateWorkflowInstructions();
}

function commitCadAnnotationIfReady() {
  const tool = state.cad.tool;
  if (tool === "polyline") {
    return;
  }

  const needed = expectedPointsForTool(tool);
  if (state.cad.pending.length < needed) {
    return;
  }
  if (tool === "whitmore") {
    try {
      const result = buildWhitmoreAnnotations(state.cad.pending.slice(0, 4));
      state.cad.annotations.push(result.helper);
      for (const seg of result.segments) {
        state.cad.annotations.push(seg);
      }
      state.cad.pending = [];
      state.cad.cursorCanvasPoint = null;
      state.cad.cursorSnapped = false;
      renderRectifiedWithCadOverlay();
      setCadReadout();
      updateButtons();
      updateWorkflowInstructions();
      setStatus("Whitmore generated. Segments 1-5, 2-6, and 5-6 added.");
    } catch (error) {
      state.cad.pending = [];
      state.cad.cursorCanvasPoint = null;
      state.cad.cursorSnapped = false;
      renderRectifiedWithCadOverlay();
      setStatus(error.message);
    }
    return;
  }
  const annotation = makeAnnotation(tool, state.cad.pending.slice(0, needed));
  if (annotation) {
    if (tool === "calibration") {
      state.cad.calibrationSamples.push(annotation.raw);
      annotation.sampleIndex = state.cad.calibrationSamples.length;
      const solved = applyCalibrationFromSamples();
      if (solved) {
        setStatus(
          `Calibration solved from 4 samples. Scale factor set to ${state.cad.scaleFactor.toFixed(6)}.`
        );
        setCadTool("distance");
      } else {
        const remaining = 4 - state.cad.calibrationSamples.length;
        setStatus(`Calibration sample recorded. ${remaining} more sample(s) needed.`);
      }
    }
    state.cad.annotations.push(annotation);
  }
  state.cad.pending = [];
  state.cad.cursorCanvasPoint = null;
  state.cad.cursorSnapped = false;
  state.cad.hoverAnnotationIndex = null;
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
  state.cad.suppressNextClick = false;
  renderRectifiedWithCadOverlay();
  setCadReadout();
  updateButtons();
  updateWorkflowInstructions();
  if (annotation && tool !== "calibration") {
    setStatus(`CAD: ${annotationLabel(annotation)}`);
  }
}

function finishPolyline() {
  if (state.cad.tool !== "polyline") {
    setStatus("Switch tool to Polyline Length first.");
    return;
  }
  if (state.cad.pending.length < 2) {
    setStatus("Polyline needs at least 2 points.");
    return;
  }
  const annotation = makeAnnotation("polyline", state.cad.pending.slice());
  if (annotation) {
    state.cad.annotations.push(annotation);
  }
  state.cad.pending = [];
  state.cad.cursorCanvasPoint = null;
  state.cad.cursorSnapped = false;
  state.cad.hoverAnnotationIndex = null;
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
  state.cad.suppressNextClick = false;
  renderRectifiedWithCadOverlay();
  setCadReadout();
  if (annotation) {
    setStatus(`CAD: ${annotationLabel(annotation)}`);
  }
}

function handleOutputCanvasClick(event) {
  if (state.pan.enabled) {
    return;
  }
  if (state.cad.suppressNextClick) {
    state.cad.suppressNextClick = false;
    return;
  }
  if (state.activeView !== "rectified" || outputCanvas.dataset.ready !== "true") {
    return;
  }
  if (state.cad.tool !== "calibration" && !state.cad.calibrated) {
    setStatus("Complete mandatory 4-sample calibration first.");
    state.cad.tool = "calibration";
    updateCadToolButtonsUI();
    return;
  }
  if (!state.rectifiedFrame) {
    return;
  }
  const rawCanvasPoint = getCanvasPoint(event, outputCanvas);
  const snapResult = snapRectifiedCanvasPoint(rawCanvasPoint);
  const canvasPoint = snapResult.point;
  const worldPoint = rectifiedCanvasToWorld(canvasPoint.x, canvasPoint.y);
  if (!worldPoint) {
    return;
  }
  state.cad.cursorCanvasPoint = canvasPoint;
  state.cad.cursorSnapped = snapResult.snapped;
  state.cad.pending.push(worldPoint);
  if (state.cad.tool === "whitmore" && state.cad.pending.length < 4) {
    setStatus(`Whitmore: point ${state.cad.pending.length}/4 set. Continue selecting points 1-4.`);
  }
  if (state.cad.tool === "polyline") {
    renderRectifiedWithCadOverlay();
    setCadReadout();
    setStatus(`Polyline point ${state.cad.pending.length} added. Click Finish Polyline when done.`);
    return;
  }
  commitCadAnnotationIfReady();
}

function handleOutputCanvasMove(event) {
  if (state.pan.dragging) {
    return;
  }
  if (state.activeView !== "rectified" || outputCanvas.dataset.ready !== "true") {
    return;
  }
  const rawCanvasPoint = getCanvasPoint(event, outputCanvas);
  if (state.cad.dragAnnotationIndex !== null) {
    const idx = state.cad.dragAnnotationIndex;
    const annotation = state.cad.annotations[idx];
    const labelInfo = getAnnotationLabelCanvasPosition(annotation);
    if (labelInfo) {
      const delta = state.cad.dragLabelDelta || { x: 0, y: 0 };
      const nextLabel = { x: rawCanvasPoint.x - delta.x, y: rawCanvasPoint.y - delta.y };
      annotation.labelOffset = {
        x: nextLabel.x - labelInfo.anchor.x,
        y: nextLabel.y - labelInfo.anchor.y,
      };
    }
    state.cad.cursorCanvasPoint = null;
    state.cad.cursorSnapped = false;
    renderRectifiedWithCadOverlay();
    return;
  }

  state.cad.hoverAnnotationIndex = findAnnotationLabelAtCanvasPoint(rawCanvasPoint);
  const snapResult = snapRectifiedCanvasPoint(rawCanvasPoint);
  state.cad.cursorCanvasPoint = snapResult.point;
  state.cad.cursorSnapped = snapResult.snapped;
  renderRectifiedWithCadOverlay();
}

function handleOutputCanvasLeave() {
  state.cad.hoverAnnotationIndex = null;
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
  state.cad.suppressNextClick = false;
  state.cad.cursorCanvasPoint = null;
  state.cad.cursorSnapped = false;
  renderRectifiedWithCadOverlay();
}

function handleOutputCanvasMouseDown(event) {
  if (beginPanDrag(event)) {
    return;
  }
  if (state.activeView !== "rectified" || outputCanvas.dataset.ready !== "true") {
    return;
  }
  const p = getCanvasPoint(event, outputCanvas);
  const hit = findAnnotationLabelAtCanvasPoint(p);
  if (hit === null) {
    return;
  }
  const annotation = state.cad.annotations[hit];
  const labelInfo = getAnnotationLabelCanvasPosition(annotation);
  if (!labelInfo) {
    return;
  }
  state.cad.dragAnnotationIndex = hit;
  state.cad.hoverAnnotationIndex = hit;
  state.cad.dragLabelDelta = {
    x: p.x - labelInfo.x,
    y: p.y - labelInfo.y,
  };
  state.cad.suppressNextClick = true;
  renderRectifiedWithCadOverlay();
}

function handleOutputCanvasMouseUp() {
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
}

function handleSourceCanvasMouseDown(event) {
  beginPanDrag(event);
}

function setCadTool(tool) {
  if (!toolButtons[tool]) {
    return;
  }
  if (tool === "calibration" && (state.cad.calibrated || state.cad.calibrationSamples.length > 0)) {
    restartCalibrationProcedure();
    return;
  }
  if (tool !== "calibration" && !state.cad.calibrated) {
    setStatus("Complete 4 calibration samples first.");
    return;
  }
  state.cad.tool = tool;
  state.cad.pending = [];
  state.cad.cursorCanvasPoint = null;
  state.cad.cursorSnapped = false;
  state.cad.hoverAnnotationIndex = null;
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
  state.cad.suppressNextClick = false;
  updateCadToolButtonsUI();
  setCadReadout();
  updateWorkflowInstructions();
}

function handleCalibrationExpectedChange() {
  const expected = Number(calibrationExpectedInput.value);
  if (!Number.isFinite(expected) || expected <= 0) {
    return;
  }
  state.cad.calibrationExpected = expected;
  applyCalibrationFromSamples();
  renderRectifiedWithCadOverlay();
  setCadReadout();
}

function handleScaleFactorChange() {
  const factor = Number(scaleFactorInput.value);
  if (!Number.isFinite(factor) || factor <= 0) {
    return;
  }
  state.cad.scaleFactor = factor;
  state.cad.calibrationStats = null;
  renderRectifiedWithCadOverlay();
  setCadReadout();
}

function undoCad() {
  state.cad.pending = [];
  state.cad.cursorCanvasPoint = null;
  state.cad.cursorSnapped = false;
  state.cad.hoverAnnotationIndex = null;
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
  state.cad.suppressNextClick = false;
  const removed = state.cad.annotations.pop();
  if (removed && removed.type === "calibration") {
    recomputeCalibrationFromAnnotations();
    scaleFactorInput.value = state.cad.scaleFactor.toFixed(6);
  }
  renderRectifiedWithCadOverlay();
  updateButtons();
  setCadReadout();
  updateWorkflowInstructions();
}

function clearCad() {
  state.cad.pending = [];
  state.cad.cursorCanvasPoint = null;
  state.cad.cursorSnapped = false;
  state.cad.hoverAnnotationIndex = null;
  state.cad.dragAnnotationIndex = null;
  state.cad.dragLabelDelta = null;
  state.cad.suppressNextClick = false;
  state.cad.annotations = [];
  state.cad.calibrationSamples = [];
  state.cad.calibrationStats = null;
  state.cad.calibrated = false;
  state.cad.tool = "calibration";
  state.cad.scaleFactor = 1;
  scaleFactorInput.value = "1";
  updateCadToolButtonsUI();
  renderRectifiedWithCadOverlay();
  updateButtons();
  setCadReadout();
  updateWorkflowInstructions();
}

async function handleFileChange() {
  const file = fileInput.files?.[0];
  if (!file) {
    return;
  }

  try {
    const image = await readFileAsImage(file);
    state.image = image;
    state.points = [];
    state.lastMetrics = null;

    offscreen.width = image.width;
    offscreen.height = image.height;
    offCtx.drawImage(image, 0, 0);

    outputCanvas.dataset.ready = "false";
    state.activeView = "source";
    resetCadState();
    clearOutputCanvas();
    drawSource();
    updateActiveViewUI();
    setMetrics(null);
    updateButtons();
    updateWorkflowInstructions();

    const need = requiredPoints();
    if (modeSelect.value === "9pt") {
      setStatus(
        `Loaded ${file.name} (${image.width} x ${image.height}). Select ${need} points: top-to-bottom, then left-to-right (skip center in horizontal pass).`
      );
    } else {
      setStatus(`Loaded ${file.name} (${image.width} x ${image.height}). Select 4 points: Top, Bottom, Left, Right.`);
    }
  } catch (error) {
    state.image = null;
    state.points = [];
    state.lastMetrics = null;
    state.rectifiedFrame = null;
    state.outputBaseImageData = null;
    drawSource();
    setMetrics(null);
    resetCadState();
    updateButtons();
    setStatus(`Failed to load image: ${error.message}`);
    updateWorkflowInstructions();
  }
}

function clearPoints() {
  state.points = [];
  state.lastMetrics = null;
  outputCanvas.dataset.ready = "false";
  state.activeView = "source";
  resetCadState();
  drawSource();
  updateActiveViewUI();
  setMetrics(null);
  updateButtons();
  setStatus("Points cleared.");
  updateWorkflowInstructions();
}

function rectifyFourPoint() {
  const refSize = Number(refSizeInput.value);
  const refDist = Number(refDistInput.value);
  if (![8, 24].includes(refSize)) {
    throw new Error("Reference size must be 8 or 24 inches.");
  }
  if (!Number.isFinite(refDist) || refDist <= 0) {
    throw new Error("Distance must be a positive number (feet).");
  }

  const offset = refSize === 8 ? 2.02 + 0.12 : 2.13 + 0.12;
  const denom = refDist * 12 - offset;
  if (denom <= 0) {
    throw new Error("Distance is too small for offset correction.");
  }
  const offsetCorrect = (refDist * 12) / denom;
  const half = (refSize / 2) * offsetCorrect;

  const worldPoints = [
    { x: 0, y: half },
    { x: 0, y: -half },
    { x: -half, y: 0 },
    { x: half, y: 0 },
  ];
  const HworldToImage = solveHomography(worldPoints, state.points);
  const pixel = computePixelScaleFourPoint(refSize, offsetCorrect, state.points);
  const bounds = computeMatlabBounds(state.image.width, state.image.height, HworldToImage, pixel);

  let outW;
  let outH;
  const aspect = (bounds.xmax - bounds.xmin) / (bounds.ymax - bounds.ymin);
  const autoFit = autoFit4PtInput.checked;
  if (autoFit) {
    const size = computeAutoOutputSize(bounds);
    outW = size.outW;
    outH = size.outH;
  } else {
    const maxW = Number(widthInput.value);
    const maxH = Number(heightInput.value);
    if (!isValidDimension(maxW) || !isValidDimension(maxH)) {
      throw new Error("Output width and height must be between 100 and 4000.");
    }

    outW = Math.round(maxW);
    outH = Math.round(outW / aspect);
    if (outH > maxH) {
      outH = Math.round(maxH);
      outW = Math.round(outH * aspect);
    }
    outW = Math.max(100, Math.min(2500, outW));
    outH = Math.max(100, Math.min(2500, outH));
  }

  if (outW * outH > 5000000) {
    throw new Error("Output is too large for browser processing. Keep width*height <= 5,000,000.");
  }

  const spanX = bounds.xmax - bounds.xmin;
  const spanY = bounds.ymax - bounds.ymin;
  const srcImageData = offCtx.getImageData(0, 0, state.image.width, state.image.height);
  const outImageData = warpImageNearest(srcImageData, state.image.width, state.image.height, outW, outH, (x, y) =>
    project(
      HworldToImage,
      bounds.xmin + (x / Math.max(outW - 1, 1)) * spanX,
      bounds.ymax - (y / Math.max(outH - 1, 1)) * spanY
    )
  );

  outputCanvas.width = outW;
  outputCanvas.height = outH;
  outputCtx.putImageData(outImageData, 0, 0);
  state.outputBaseImageData = outputCtx.getImageData(0, 0, outW, outH);
  state.rectifiedFrame = { bounds, width: outW, height: outH };
  state.cad.pending = [];
  state.cad.annotations = [];
  state.cad.calibrationSamples = [];
  state.cad.calibrationStats = null;
  state.cad.scaleFactor = 1;
  scaleFactorInput.value = "1";
  applyCanvasZoom("output");

  return {
    mode: "4pt",
    refSizeIn: refSize,
    refDistFt: refDist,
    offsetCorrect,
    pixelInPerPixel: pixel,
    autoFitOutput: autoFit,
    output: { width: outW, height: outH },
    bounds,
    HworldToImage,
  };
}

function rectifyNinePoint() {
  const refSize = Number(refSizeInput.value);
  const refDist = Number(refDistInput.value);

  if (![8, 24].includes(refSize)) {
    throw new Error("Reference size must be 8 or 24 inches.");
  }
  if (!Number.isFinite(refDist) || refDist <= 0) {
    throw new Error("Distance must be a positive number (feet).");
  }

  const offset = refSize === 8 ? 2.02 + 0.12 : 2.13 + 0.12;
  const denom = refDist * 12 - offset;
  if (denom <= 0) {
    throw new Error("Distance is too small for offset correction.");
  }
  const offsetCorrect = (refDist * 12) / denom;

  const worldPoints = getWorldPointsFromCrossLayout(refSize, offsetCorrect);
  const HworldToImage = solveHomography(worldPoints, state.points);

  const { rmse, sigma_e } = computeNinePointMetrics(worldPoints, state.points, HworldToImage);
  const pixel = computePixelScale(refSize, offsetCorrect, state.points);
  const measurement_error = 2 * (rmse + 3 * sigma_e) + 2 * pixel;
  const percent_error = (measurement_error * 100) / (refSize * offsetCorrect);

  const bounds = computeMatlabBounds(state.image.width, state.image.height, HworldToImage, pixel);
  const outW = Math.min(2500, Math.max(1, Math.round((bounds.xmax - bounds.xmin) / pixel) + 1));
  const outH = Math.min(2500, Math.max(1, Math.round((bounds.ymax - bounds.ymin) / pixel) + 1));

  const srcImageData = offCtx.getImageData(0, 0, state.image.width, state.image.height);
  const outImageData = warpImageNearest(srcImageData, state.image.width, state.image.height, outW, outH, (x, y) => {
    const wx = bounds.xmin + x * pixel;
    // Canvas rows grow downward; world Y in this model grows upward.
    // Flip Y lookup so "top" control points stay visually at the top.
    const wy = bounds.ymax - y * pixel;
    return project(HworldToImage, wx, wy);
  });

  outputCanvas.width = outW;
  outputCanvas.height = outH;
  outputCtx.putImageData(outImageData, 0, 0);
  state.outputBaseImageData = outputCtx.getImageData(0, 0, outW, outH);
  state.rectifiedFrame = { bounds, width: outW, height: outH };
  state.cad.pending = [];
  state.cad.annotations = [];
  state.cad.calibrationSamples = [];
  state.cad.calibrationStats = null;
  state.cad.scaleFactor = 1;
  scaleFactorInput.value = "1";
  applyCanvasZoom("output");

  return {
    mode: "9pt",
    refSizeIn: refSize,
    refDistFt: refDist,
    offsetCorrect,
    rmse,
    sigma_e,
    measurement_error,
    percent_error,
    pixelInPerPixel: pixel,
    bounds,
    output: { width: outW, height: outH },
    HworldToImage,
  };
}

function rectify() {
  const need = requiredPoints();
  if (!state.image || state.points.length !== need) {
    setStatus(`Need an image and exactly ${need} points.`);
    return;
  }

  try {
    setStatus("Computing homography and rectifying image...");
    const metrics = modeSelect.value === "9pt" ? rectifyNinePoint() : rectifyFourPoint();
    state.lastMetrics = metrics;
    setMetrics(metrics);
    renderRectifiedWithCadOverlay();
    setCadReadout();

    outputCanvas.dataset.ready = "true";
    state.activeView = "rectified";
    updateActiveViewUI();
    updateButtons();
    setStatus("Rectification complete.");
    updateWorkflowInstructions();
  } catch (error) {
    outputCanvas.dataset.ready = "false";
    updateButtons();
    setStatus(`Rectification failed: ${error.message}`);
    updateWorkflowInstructions();
  }
}

function toggleActiveView() {
  if (state.activeView === "source") {
    if (outputCanvas.dataset.ready !== "true") {
      setStatus("Rectified view is not available yet. Click Rectify first.");
      return;
    }
    state.activeView = "rectified";
  } else {
    state.activeView = "source";
  }
  updateActiveViewUI();
}

function downloadOutput() {
  if (outputCanvas.dataset.ready !== "true") {
    return;
  }
  const link = document.createElement("a");
  link.href = outputCanvas.toDataURL("image/png");
  link.download = modeSelect.value === "9pt" ? "rectified_9pt.png" : "rectified_4pt.png";
  link.click();
}

function handleModeChange() {
  updateModeUI();
  clearPoints();
  drawSource();
  updateButtons();
  if (modeSelect.value === "9pt") {
    setStatus("Mode switched to MATLAB 9-point control. Click top-to-bottom, then left-to-right (skip center).");
  } else {
    setStatus("Mode switched to 4-point perspective. Click Top, Bottom, Left, Right.");
  }
  updateWorkflowInstructions();
}

fileInput.addEventListener("change", handleFileChange);
modeSelect.addEventListener("change", handleModeChange);
autoFit4PtInput.addEventListener("change", updateFourPointOutputInputs);
imageViewport.addEventListener("wheel", (event) => handleViewportWheel(getActiveViewKind(), event), { passive: false });
resetActiveViewButton.addEventListener("click", () => resetView(getActiveViewKind()));
toggleViewButton.addEventListener("click", toggleActiveView);
sourceCanvas.addEventListener("click", handleCanvasClick);
outputCanvas.addEventListener("click", handleOutputCanvasClick);
sourceCanvas.addEventListener("mousedown", handleSourceCanvasMouseDown);
outputCanvas.addEventListener("mousedown", handleOutputCanvasMouseDown);
outputCanvas.addEventListener("mouseup", handleOutputCanvasMouseUp);
outputCanvas.addEventListener("mousemove", handleOutputCanvasMove);
outputCanvas.addEventListener("mouseleave", handleOutputCanvasLeave);
window.addEventListener("mousemove", handleGlobalMouseMove);
window.addEventListener("mouseup", handleOutputCanvasMouseUp);
window.addEventListener("mouseup", endPanDrag);
cadToolbar.addEventListener("click", (event) => {
  const button = event.target.closest(".tool-btn");
  if (!button) {
    return;
  }
  if (button === panToggleButton) {
    togglePanMode();
    return;
  }
  if (button === snapToggleButton) {
    state.cad.snapEnabled = !state.cad.snapEnabled;
    updateSnapUI();
    return;
  }
  const tool = Object.entries(toolButtons).find(([, el]) => el === button)?.[0];
  if (!tool) {
    return;
  }
  setCadTool(tool);
});
calibrationExpectedInput.addEventListener("change", handleCalibrationExpectedChange);
scaleFactorInput.addEventListener("change", handleScaleFactorChange);
finishPolylineButton.addEventListener("click", finishPolyline);
undoCadButton.addEventListener("click", undoCad);
clearCadButton.addEventListener("click", clearCad);
clearButton.addEventListener("click", clearPoints);
rectifyButton.addEventListener("click", rectify);
downloadButton.addEventListener("click", downloadOutput);

updateModeUI();
updateFourPointOutputInputs();
applyCanvasZoom("source");
applyCanvasZoom("output");
clearOutputCanvas();
drawSource();
state.cad.tool = "calibration";
state.cad.calibrationExpected = Number(calibrationExpectedInput.value) || 6;
state.cad.scaleFactor = Number(scaleFactorInput.value) || 1;
updateCadToolButtonsUI();
updateSnapUI();
setCadReadout();
updateWorkflowInstructions();
updateActiveViewUI();
setMetrics(null);
updateButtons();
