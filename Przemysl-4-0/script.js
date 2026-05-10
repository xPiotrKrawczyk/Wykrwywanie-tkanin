const controls = {
  imageUpload: document.querySelector("#imageUpload"),
  loadDemoButton: document.querySelector("#loadDemoButton"),
  analyzeButton: document.querySelector("#analyzeButton"),
  sensitivity: document.querySelector("#sensitivity"),
  minArea: document.querySelector("#minArea"),
  showOverlay: document.querySelector("#showOverlay"),
};

const outputs = {
  sensitivity: document.querySelector('[data-output="sensitivity"]'),
  minArea: document.querySelector('[data-output="minArea"]'),
};

const statFields = {
  count: document.querySelector('[data-stat="count"]'),
  coverage: document.querySelector('[data-stat="coverage"]'),
  dominant: document.querySelector('[data-stat="dominant"]'),
};

const liveFields = {
  confidence: document.querySelector('[data-live="confidence"]'),
  priority: document.querySelector('[data-live="priority"]'),
  risk: document.querySelector('[data-live="risk"]'),
  recommendation: document.querySelector('[data-live="recommendation"]'),
  analysisSize: document.querySelector('[data-live="analysisSize"]'),
  summary: document.querySelector('[data-live="summary"]'),
  analysisState: document.querySelector('[data-live="analysisState"]'),
};

const detectionList = document.querySelector("#detectionList");
const displayCanvas = document.querySelector("#fabricCanvas");
const maskCanvas = document.querySelector("#maskCanvas");
const displayCtx = displayCanvas.getContext("2d");
const maskCtx = maskCanvas.getContext("2d");

const sourceCanvas = document.createElement("canvas");
const sourceCtx = sourceCanvas.getContext("2d", { willReadFrequently: true });

let currentResult = null;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function fitContain(srcWidth, srcHeight, maxWidth, maxHeight) {
  const scale = Math.min(maxWidth / srcWidth, maxHeight / srcHeight);
  const width = srcWidth * scale;
  const height = srcHeight * scale;

  return {
    x: (maxWidth - width) / 2,
    y: (maxHeight - height) / 2,
    width,
    height,
  };
}

function updateControlOutputs() {
  outputs.sensitivity.textContent = `${controls.sensitivity.value}/100`;
  outputs.minArea.textContent = `${controls.minArea.value} px`;
}

function drawDemoFabric() {
  const width = 1280;
  const height = 840;

  sourceCanvas.width = width;
  sourceCanvas.height = height;

  const background = sourceCtx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#f1eee8");
  background.addColorStop(1, "#ddd7ce");
  sourceCtx.fillStyle = background;
  sourceCtx.fillRect(0, 0, width, height);

  const columns = 34;
  const rows = 22;
  const cellW = width / columns;
  const cellH = height / rows;

  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const tone = 220 - ((x + y) % 3) * 6 - (y % 2) * 3;
      sourceCtx.fillStyle = `rgb(${tone}, ${tone - 1}, ${tone - 3})`;
      sourceCtx.fillRect(x * cellW, y * cellH, cellW, cellH);
    }
  }

  sourceCtx.strokeStyle = "rgba(135, 128, 120, 0.28)";
  sourceCtx.lineWidth = 1;

  for (let x = 0; x <= columns; x += 1) {
    sourceCtx.beginPath();
    sourceCtx.moveTo(x * cellW, 0);
    sourceCtx.lineTo(x * cellW, height);
    sourceCtx.stroke();
  }

  for (let y = 0; y <= rows; y += 1) {
    sourceCtx.beginPath();
    sourceCtx.moveTo(0, y * cellH);
    sourceCtx.lineTo(width, y * cellH);
    sourceCtx.stroke();
  }

  for (let i = 0; i < 60; i += 1) {
    const x = (i * 83) % width;
    const shade = 214 + (i % 5) * 3;
    sourceCtx.fillStyle = `rgba(${shade}, ${shade - 3}, ${shade - 6}, 0.18)`;
    sourceCtx.fillRect(x, 0, 2, height);
  }

  const stain = sourceCtx.createRadialGradient(340, 240, 12, 340, 240, 64);
  stain.addColorStop(0, "rgba(55, 55, 55, 0.88)");
  stain.addColorStop(0.45, "rgba(82, 82, 82, 0.52)");
  stain.addColorStop(1, "rgba(50, 50, 50, 0)");
  sourceCtx.fillStyle = stain;
  sourceCtx.beginPath();
  sourceCtx.arc(340, 240, 70, 0, Math.PI * 2);
  sourceCtx.fill();

  sourceCtx.strokeStyle = "rgba(72, 72, 72, 0.95)";
  sourceCtx.lineWidth = 8;
  sourceCtx.beginPath();
  sourceCtx.moveTo(710, 480);
  sourceCtx.lineTo(744, 446);
  sourceCtx.lineTo(772, 470);
  sourceCtx.lineTo(806, 434);
  sourceCtx.lineTo(844, 462);
  sourceCtx.stroke();

  sourceCtx.fillStyle = "rgba(96, 89, 82, 0.35)";
  sourceCtx.fillRect(930, 170, 160, 98);
  sourceCtx.strokeStyle = "rgba(76, 69, 64, 0.95)";
  sourceCtx.lineWidth = 3;

  for (let y = 182; y < 252; y += 12) {
    sourceCtx.beginPath();
    sourceCtx.moveTo(940, y);
    sourceCtx.lineTo(1082, y);
    sourceCtx.stroke();
  }
}

function loadImageFile(file) {
  const url = URL.createObjectURL(file);
  const image = new Image();

  image.onload = () => {
    const maxDimension = 1600;
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    sourceCanvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    sourceCanvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    sourceCtx.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);
    sourceCtx.drawImage(image, 0, 0, sourceCanvas.width, sourceCanvas.height);
    URL.revokeObjectURL(url);
    analyzeCurrentImage(`Przeanalizowano plik: ${file.name}`);
  };

  image.onerror = () => {
    URL.revokeObjectURL(url);
    liveFields.analysisState.textContent = "Nie udało się odczytać obrazu.";
  };

  image.src = url;
}

function getIntegralSum(integral, stride, x0, y0, x1, y1) {
  const a = integral[y0 * stride + x0];
  const b = integral[y0 * stride + (x1 + 1)];
  const c = integral[(y1 + 1) * stride + x0];
  const d = integral[(y1 + 1) * stride + (x1 + 1)];
  return d - b - c + a;
}

function smoothMask(mask, width, height) {
  const pass1 = new Uint8Array(mask.length);
  const pass2 = new Uint8Array(mask.length);

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      let neighbors = 0;

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (mask[(y + dy) * width + (x + dx)]) neighbors += 1;
        }
      }

      if (mask[index]) pass1[index] = neighbors >= 3 ? 1 : 0;
      else pass1[index] = neighbors >= 6 ? 1 : 0;
    }
  }

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = y * width + x;
      let neighbors = 0;

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (pass1[(y + dy) * width + (x + dx)]) neighbors += 1;
        }
      }

      if (pass1[index]) pass2[index] = neighbors >= 2 ? 1 : 0;
      else pass2[index] = neighbors >= 7 ? 1 : 0;
    }
  }

  return pass2;
}

function classifyComponent(component, frameArea) {
  const width = component.maxX - component.minX + 1;
  const height = component.maxY - component.minY + 1;
  const aspect = Math.max(width / Math.max(height, 1), height / Math.max(width, 1));
  const fillRatio = component.area / Math.max(width * height, 1);
  const footprint = (width * height) / frameArea;

  if (aspect > 3.2 && component.area < frameArea * 0.025) return "Zerwana nić";
  if (fillRatio > 0.55 && component.meanGray < 128) return "Plama / zabrudzenie";
  if (footprint > 0.05 || fillRatio < 0.35) return "Zaburzenie gęstości splotu";
  return "Anomalia tekstury";
}

function extractComponents(mask, width, height, scores, gray, minArea) {
  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const components = [];
  const frameArea = width * height;

  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index] || visited[index]) continue;

    let head = 0;
    let tail = 0;
    queue[tail++] = index;
    visited[index] = 1;

    let area = 0;
    let sumScore = 0;
    let sumGray = 0;
    let minX = width;
    let minY = height;
    let maxX = 0;
    let maxY = 0;
    let touchesLeft = false;
    let touchesRight = false;
    let touchesTop = false;
    let touchesBottom = false;

    while (head < tail) {
      const current = queue[head++];
      const x = current % width;
      const y = (current / width) | 0;

      area += 1;
      sumScore += scores[current];
      sumGray += gray[current];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (x === 0) touchesLeft = true;
      if (x === width - 1) touchesRight = true;
      if (y === 0) touchesTop = true;
      if (y === height - 1) touchesBottom = true;

      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (!mask[next] || visited[next]) continue;
          visited[next] = 1;
          queue[tail++] = next;
        }
      }
    }

    if (area < minArea) continue;

    const boxWidth = maxX - minX + 1;
    const boxHeight = maxY - minY + 1;
    const meanScore = sumScore / area;
    const meanGray = sumGray / area;
    const fillRatio = area / Math.max(boxWidth * boxHeight, 1);
    const boxCoverage = (boxWidth * boxHeight) / frameArea;
    const edgeTouches = Number(touchesLeft) + Number(touchesRight) + Number(touchesTop) + Number(touchesBottom);

    if (boxCoverage > 0.65 && fillRatio < 0.24) continue;
    if (boxWidth > width * 0.85 && boxHeight > height * 0.85 && fillRatio < 0.3) continue;
    if (boxCoverage > 0.5 && edgeTouches >= 3 && fillRatio < 0.28) continue;

    const component = {
      area,
      minX,
      minY,
      maxX,
      maxY,
      boxWidth,
      boxHeight,
      meanScore,
      meanGray,
      fillRatio,
      rawConfidence:
        meanScore * 1.5 +
        fillRatio * 1.2 +
        Math.log(area + 1) * 0.18 +
        Math.min(boxCoverage * 3.5, 0.8),
    };

    component.label = classifyComponent(component, frameArea);
    components.push(component);
  }

  if (components.length > 0) {
    const rawValues = components.map((component) => component.rawConfidence);
    const minRaw = Math.min(...rawValues);
    const maxRaw = Math.max(...rawValues);
    const spread = Math.max(0.18, maxRaw - minRaw);

    components.forEach((component) => {
      const relativeScore = (component.rawConfidence - minRaw) / spread;
      const structuralStrength = clamp(
        component.meanScore * 3 +
          component.fillRatio * 10 +
          Math.log(component.area + 1) * 1.4,
        10,
        22,
      );

      let labelBonus = 0;
      if (component.label === "Plama / zabrudzenie") labelBonus = 2;
      else if (component.label === "Zerwana nić") labelBonus = 1.2;
      else if (component.label === "Zaburzenie gęstości splotu") labelBonus = 0.8;

      component.confidence = round1(
        clamp(50 + structuralStrength + relativeScore * 12 + labelBonus, 58, 96),
      );

      delete component.rawConfidence;
    });
  }

  components.sort((left, right) => {
    const leftValue = left.confidence * 1000 + left.area;
    const rightValue = right.confidence * 1000 + right.area;
    return rightValue - leftValue;
  });

  components.forEach((component, index) => {
    component.id = index + 1;
  });

  return components;
}

function buildPreviewCanvases(width, height, gray, mask) {
  const overlayCanvas = document.createElement("canvas");
  overlayCanvas.width = width;
  overlayCanvas.height = height;

  const maskPreviewCanvas = document.createElement("canvas");
  maskPreviewCanvas.width = width;
  maskPreviewCanvas.height = height;

  const overlayCtx = overlayCanvas.getContext("2d");
  const maskPreviewCtx = maskPreviewCanvas.getContext("2d");
  const overlayImage = overlayCtx.createImageData(width, height);
  const maskImage = maskPreviewCtx.createImageData(width, height);

  for (let index = 0; index < mask.length; index += 1) {
    const offset = index * 4;
    const tone = clamp(Math.round(gray[index] * 0.52), 18, 255);

    if (mask[index]) {
      overlayImage.data[offset] = 179;
      overlayImage.data[offset + 1] = 32;
      overlayImage.data[offset + 2] = 56;
      overlayImage.data[offset + 3] = 160;

      maskImage.data[offset] = 179;
      maskImage.data[offset + 1] = 32;
      maskImage.data[offset + 2] = 56;
      maskImage.data[offset + 3] = 255;
    } else {
      overlayImage.data[offset + 3] = 0;

      maskImage.data[offset] = tone;
      maskImage.data[offset + 1] = tone;
      maskImage.data[offset + 2] = tone;
      maskImage.data[offset + 3] = 255;
    }
  }

  overlayCtx.putImageData(overlayImage, 0, 0);
  maskPreviewCtx.putImageData(maskImage, 0, 0);

  return { overlayCanvas, maskPreviewCanvas };
}

function analyzePixels(imageData, sensitivity, minArea) {
  const { width, height, data } = imageData;
  const pixelCount = width * height;
  const gray = new Float32Array(pixelCount);
  const diffBuffer = new Float32Array(pixelCount);
  const scores = new Float32Array(pixelCount);
  const stride = width + 1;
  const integral = new Float64Array((width + 1) * (height + 1));
  const integralSq = new Float64Array((width + 1) * (height + 1));

  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    let rowSqSum = 0;

    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      const offset = index * 4;
      const value =
        data[offset] * 0.299 +
        data[offset + 1] * 0.587 +
        data[offset + 2] * 0.114;

      gray[index] = value;
      rowSum += value;
      rowSqSum += value * value;

      integral[(y + 1) * stride + (x + 1)] = integral[y * stride + (x + 1)] + rowSum;
      integralSq[(y + 1) * stride + (x + 1)] = integralSq[y * stride + (x + 1)] + rowSqSum;
    }
  }

  const radius = Math.max(6, Math.round(Math.min(width, height) / 24));
  let scoreSum = 0;
  let scoreSqSum = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const y0 = Math.max(0, y - radius);
      const x1 = Math.min(width - 1, x + radius);
      const y1 = Math.min(height - 1, y + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const index = y * width + x;

      const sum = getIntegralSum(integral, stride, x0, y0, x1, y1);
      const sumSq = getIntegralSum(integralSq, stride, x0, y0, x1, y1);
      const mean = sum / area;
      const variance = Math.max(0, sumSq / area - mean * mean);
      const std = Math.sqrt(variance);
      const diff = Math.abs(gray[index] - mean);

      let score = diff / (std + 10);
      if (diff < 8) score *= 0.25;
      score *= 1 + Math.min(diff / 42, 1.25);

      diffBuffer[index] = diff;
      scores[index] = score;
      scoreSum += score;
      scoreSqSum += score * score;
    }
  }

  const scoreMean = scoreSum / pixelCount;
  const scoreStd = Math.sqrt(Math.max(0, scoreSqSum / pixelCount - scoreMean * scoreMean));
  const sensitivityNorm = sensitivity / 100;
  const threshold = scoreMean + (1.45 - sensitivityNorm * 0.9) * scoreStd;
  const minDiff = 10 - sensitivityNorm * 4;
  const initialMask = new Uint8Array(pixelCount);

  for (let index = 0; index < pixelCount; index += 1) {
    if (scores[index] > threshold && diffBuffer[index] > minDiff) initialMask[index] = 1;
  }

  const mask = smoothMask(initialMask, width, height);
  const components = extractComponents(mask, width, height, scores, gray, minArea);
  const detectedArea = components.reduce((sum, component) => sum + component.area, 0);
  const coverage = round1((detectedArea / pixelCount) * 100);
  const dominantType = components.length > 0 ? components[0].label : "Brak defektów";
  const topConfidence = components.length > 0 ? components[0].confidence : 0;
  const averageComponentConfidence =
    components.length > 0
      ? components.reduce((sum, component) => sum + component.confidence, 0) / components.length
      : 0;
  const confidence = round1(
    components.length > 0
      ? clamp(
          averageComponentConfidence * 0.78 +
            topConfidence * 0.22 -
            Math.max(components.length - 6, 0) * 0.35,
          58,
          94,
        )
      : 54,
  );

  let risk = "Niskie";
  if (coverage > 6 || components.length >= 4) risk = "Wysokie";
  else if (coverage > 2.5 || components.length >= 2) risk = "Średnie";

  let priority = "Niski";
  if (topConfidence > 85 || coverage > 5) priority = "Wysoki";
  else if (components.length > 0) priority = "Średni";

  let recommendation = "Brak istotnych wad. Materiał można obserwować dalej.";
  if (components.length >= 4 || coverage > 6) {
    recommendation = "Skieruj materiał do ręcznej weryfikacji i oznacz partię.";
  } else if (components.length >= 2 || topConfidence > 80) {
    recommendation = "Sprawdź wskazane obszary przed dalszym procesem.";
  } else if (components.length === 1) {
    recommendation = "Zweryfikuj lokalnie pojedynczy wskazany obszar.";
  }

  const summary =
    components.length === 0
      ? "Nie wykryto wyraźnych anomalii względem lokalnej tekstury."
      : `${components.length} wykryć • ${dominantType.toLowerCase()} • pokrycie ${coverage}%`;

  const previewCanvases = buildPreviewCanvases(width, height, gray, mask);

  return {
    width,
    height,
    components,
    coverage,
    dominantType,
    confidence,
    risk,
    priority,
    recommendation,
    summary,
    analysisSize: `${width} × ${height}`,
    overlayCanvas: previewCanvases.overlayCanvas,
    maskPreviewCanvas: previewCanvases.maskPreviewCanvas,
  };
}

function renderOriginalCanvas(result) {
  displayCtx.clearRect(0, 0, displayCanvas.width, displayCanvas.height);
  displayCtx.fillStyle = "#101113";
  displayCtx.fillRect(0, 0, displayCanvas.width, displayCanvas.height);

  const fit = fitContain(sourceCanvas.width, sourceCanvas.height, displayCanvas.width, displayCanvas.height);
  displayCtx.drawImage(sourceCanvas, fit.x, fit.y, fit.width, fit.height);

  if (controls.showOverlay.checked) {
    displayCtx.save();
    displayCtx.globalAlpha = 0.48;
    displayCtx.drawImage(result.overlayCanvas, fit.x, fit.y, fit.width, fit.height);
    displayCtx.restore();

    result.components.forEach((component) => {
      const scaleX = fit.width / result.width;
      const scaleY = fit.height / result.height;
      const x = fit.x + component.minX * scaleX;
      const y = fit.y + component.minY * scaleY;
      const width = component.boxWidth * scaleX;
      const height = component.boxHeight * scaleY;

      displayCtx.lineWidth = 3;
      displayCtx.strokeStyle = "#ff4260";
      displayCtx.fillStyle = "rgba(179, 32, 56, 0.16)";
      displayCtx.fillRect(x, y, width, height);
      displayCtx.strokeRect(x, y, width, height);

      const label = `#${component.id} ${component.label} • ${component.confidence}%`;
      displayCtx.font = "700 14px Trebuchet MS";
      const labelWidth = displayCtx.measureText(label).width + 16;
      const labelY = Math.max(12, y - 30);
      displayCtx.fillStyle = "#b32038";
      displayCtx.fillRect(x, labelY, labelWidth, 24);
      displayCtx.fillStyle = "#ffffff";
      displayCtx.fillText(label, x + 8, labelY + 16);
    });
  }
}

function renderMaskCanvas(result) {
  maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
  maskCtx.fillStyle = "#101113";
  maskCtx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);

  const fit = fitContain(result.width, result.height, maskCanvas.width, maskCanvas.height);
  maskCtx.drawImage(result.maskPreviewCanvas, fit.x, fit.y, fit.width, fit.height);
}

function renderDetectionList(result) {
  if (result.components.length === 0) {
    detectionList.innerHTML = `
      <div class="empty-state">
        Brak wykryć dla bieżącej próbki. Spróbuj zwiększyć czułość albo wgrać inne zdjęcie.
      </div>
    `;
    return;
  }

  detectionList.innerHTML = result.components
    .slice(0, 8)
    .map((component) => {
      const description = [
        `Rozmiar ${component.boxWidth} × ${component.boxHeight} px`,
        `Pole ${component.area} px`,
        `Wypełnienie ${Math.round(component.fillRatio * 100)}%`,
      ].join(" • ");

      return `
        <article class="detection-item">
          <div>
            <p class="detection-item-title">#${component.id} • ${component.label}</p>
            <p class="detection-item-meta">${description}</p>
          </div>
          <div class="detection-badge">${component.confidence}%</div>
        </article>
      `;
    })
    .join("");
}

function updateDashboard(result, message) {
  statFields.count.textContent = String(result.components.length);
  statFields.coverage.textContent = `${result.coverage}%`;
  statFields.dominant.textContent = result.dominantType;
  liveFields.confidence.textContent = `${result.confidence}%`;
  liveFields.priority.textContent = result.priority;
  liveFields.risk.textContent = result.risk;
  liveFields.recommendation.textContent = result.recommendation;
  liveFields.analysisSize.textContent = result.analysisSize;
  liveFields.summary.textContent = result.summary;
  liveFields.analysisState.textContent = message;
}

function analyzeCurrentImage(message) {
  updateControlOutputs();

  const maxAnalysisSide = 560;
  const scale = Math.min(1, maxAnalysisSide / Math.max(sourceCanvas.width, sourceCanvas.height));
  const analysisWidth = Math.max(180, Math.round(sourceCanvas.width * scale));
  const analysisHeight = Math.max(140, Math.round(sourceCanvas.height * scale));
  const analysisCanvas = document.createElement("canvas");
  const analysisCtx = analysisCanvas.getContext("2d", { willReadFrequently: true });
  analysisCanvas.width = analysisWidth;
  analysisCanvas.height = analysisHeight;
  analysisCtx.drawImage(sourceCanvas, 0, 0, analysisWidth, analysisHeight);

  const imageData = analysisCtx.getImageData(0, 0, analysisWidth, analysisHeight);
  const result = analyzePixels(
    imageData,
    Number(controls.sensitivity.value),
    Number(controls.minArea.value),
  );

  currentResult = result;
  renderOriginalCanvas(result);
  renderMaskCanvas(result);
  renderDetectionList(result);
  updateDashboard(result, message);
}

controls.imageUpload.addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (file) loadImageFile(file);
});

controls.loadDemoButton.addEventListener("click", () => {
  drawDemoFabric();
  analyzeCurrentImage("Wczytano próbkę demo.");
});

controls.analyzeButton.addEventListener("click", () => {
  if (sourceCanvas.width > 0) analyzeCurrentImage("Przeliczono analizę dla bieżącej próbki.");
});

[controls.sensitivity, controls.minArea].forEach((element) => {
  element.addEventListener("input", () => {
    updateControlOutputs();
    if (sourceCanvas.width > 0) analyzeCurrentImage("Przeliczono analizę dla bieżącej próbki.");
  });
});

controls.showOverlay.addEventListener("change", () => {
  if (currentResult) renderOriginalCanvas(currentResult);
});

drawDemoFabric();
analyzeCurrentImage("Wczytano próbkę demo.");
