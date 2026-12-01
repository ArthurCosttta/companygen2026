export function buildWebviewImageExtractScript({ msgKey = '' } = {}) {
  const safeMsgKey = JSON.stringify(String(msgKey || ''));
  return `(async () => {
    const targetMsgKey = ${safeMsgKey};
    const MAX_DIM = 960;
    const MAX_BYTES = Math.floor(1.2 * 1024 * 1024);
    const mainEl = document.querySelector('#main');
    if (!mainEl) return { ok: false, reason: 'main_not_found' };

    const isPhotoImg = (img) => {
      if (!img) return false;
      if (/^(?:figurinha|sticker)/i.test(img.alt || '')) return false;
      const msg = img.closest('[data-testid="msg-container"]');
      if (msg && (msg.querySelector('[data-icon="audio-play"], [data-icon="ptt-play"], [data-testid="audio-play"], audio'))) return false;
      const src = String(img.currentSrc || img.getAttribute('src') || img.src || '').trim();
      const isMediaUrl =
        src.startsWith('blob:') ||
        src.startsWith('data:image/') ||
        /^https:\\/\\/[^/]*whatsapp\\.net\\//i.test(src);
      if (!src || !isMediaUrl) return false;
      if (img.classList.contains('emoji') || img.hasAttribute('data-plain-text')) return false;
      if (img.closest('[data-testid="quoted-message"], [data-testid="avatar"], [data-testid="author"], header')) {
        return false;
      }
      const natW = Number(img.naturalWidth || 0);
      const natH = Number(img.naturalHeight || 0);
      const rect = img.getBoundingClientRect();
      const parentRect = img.parentElement ? img.parentElement.getBoundingClientRect() : { width: 0, height: 0 };
      const dispW = Math.max(Number(rect.width || 0), Number(img.width || 0), Number(parentRect.width || 0));
      const dispH = Math.max(Number(rect.height || 0), Number(img.height || 0), Number(parentRect.height || 0));
      if (natW > 0 && natW < 48) return false;
      if (natH > 0 && natH < 48) return false;
      return Math.max(natW, dispW) >= 48 && Math.max(natH, dispH) >= 48;
    };

    const findBubble = () => {
      const all = Array.from(mainEl.querySelectorAll('[data-testid="msg-container"], div[data-id], [data-testid^="conv-msg-"]'));
      if (targetMsgKey) {
        const exact = all.find(
          (el) =>
            el.getAttribute('data-id') === targetMsgKey ||
            el.closest('[data-id]')?.getAttribute('data-id') === targetMsgKey ||
            el.getAttribute('data-testid') === targetMsgKey ||
            el.dataset?.cgMsgKey === targetMsgKey,
        );
        if (exact) return exact;
        return null;
      }
      const imgs = Array.from(mainEl.querySelectorAll('img')).filter(isPhotoImg);
      const lastImg = imgs[imgs.length - 1];
      return lastImg ? lastImg.closest('div[data-id], [data-testid^="conv-msg-"], .message-in') || lastImg.parentElement : null;
    };

    const bubble = findBubble();
    if (!bubble) return { ok: false, reason: 'image_bubble_not_found' };

    const imgEl = Array.from(bubble.querySelectorAll('img')).find(isPhotoImg) || null;
    const canvasEl = !imgEl
      ? Array.from(bubble.querySelectorAll('canvas')).find((c) => {
          const r = c.getBoundingClientRect();
          return Math.max(c.width || 0, r.width || 0) >= 64;
        }) || null
      : null;
    if (!imgEl && !canvasEl) return { ok: false, reason: 'image_element_not_found' };

    if (imgEl && (!imgEl.complete || !imgEl.naturalWidth)) {
      const deadline = Date.now() + 3800;
      while (Date.now() < deadline && (!imgEl.complete || !imgEl.naturalWidth)) {
        await new Promise((r) => setTimeout(r, 90));
      }
    }

    const encodeSourceToJpeg = (source, srcW, srcH, maxDim) => {
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const targetW = Math.max(1, Math.round(srcW * scale));
      const targetH = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(source, 0, 0, targetW, targetH);
      for (const quality of [0.84, 0.72, 0.58, 0.45]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const commaIdx = dataUrl.indexOf(',');
        const b64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
        const approxBytes = Math.floor((b64Len * 3) / 4);
        if (approxBytes <= MAX_BYTES) {
          return { dataUrl, width: targetW, height: targetH, sizeBytes: approxBytes };
        }
      }
      return null;
    };

    let viewerDebug = '';
    const encodeFullImageFromViewer = async () => {
      if (!imgEl) return null;
      const priorImages = new Set(document.querySelectorAll('img, canvas'));
      (imgEl.closest('[data-testid="image-thumb"], [role="button"]') || imgEl).click();
      let fullImage = null;
      const deadline = Date.now() + 3500;
      try {
        while (Date.now() < deadline) {
          const viewer = document.querySelector('[data-testid="media-viewer"], [data-testid="media-viewer-container"], [role="dialog"]');
          fullImage = Array.from((viewer || document).querySelectorAll('img, canvas')).filter((candidate) => {
            if (bubble.contains(candidate) || (!viewer && priorImages.has(candidate))) return false;
            if (candidate.tagName === 'IMG' && !candidate.complete) return false;
            const rect = candidate.getBoundingClientRect();
            return (candidate.naturalWidth || candidate.width) >= 224 && (candidate.naturalHeight || candidate.height) >= 224 &&
              rect.width >= 180 && rect.height >= 180;
          }).sort((a, b) => (b.naturalWidth || b.width) * (b.naturalHeight || b.height) - (a.naturalWidth || a.width) * (a.naturalHeight || a.height))[0] || null;
          if (fullImage) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        if (!fullImage) {
          viewerDebug = JSON.stringify(Array.from(document.querySelectorAll('img, canvas'))
            .filter((candidate) => !priorImages.has(candidate))
            .slice(-8).map((candidate) => {
              const rect = candidate.getBoundingClientRect();
              return [candidate.tagName, candidate.naturalWidth || candidate.width || 0, candidate.naturalHeight || candidate.height || 0, Math.round(rect.width), Math.round(rect.height)];
            }));
          return null;
        }
        const w = fullImage.naturalWidth || fullImage.width;
        const h = fullImage.naturalHeight || fullImage.height;
        return encodeSourceToJpeg(fullImage, w, h, MAX_DIM) || encodeSourceToJpeg(fullImage, w, h, 640);
      } finally {
        const close = Array.from(document.querySelectorAll('button, [role="button"]')).find((candidate) => {
          const label = String(candidate.getAttribute('aria-label') || candidate.getAttribute('title') || candidate.getAttribute('data-testid') || '').trim();
          return /^(?:fechar|close|media-viewer-close)$/i.test(label);
        });
        if (close) close.click();
      }
    };

    try {
      const sourceEl = imgEl || canvasEl;
      let srcW = Number(imgEl ? imgEl.naturalWidth || imgEl.width : canvasEl.width) || 0;
      let srcH = Number(imgEl ? imgEl.naturalHeight || imgEl.height : canvasEl.height) || 0;
      if (srcW < 48 || srcH < 48) {
        return { ok: false, reason: 'image_too_small' };
      }
      let encoded = null;
      try {
        encoded = (srcW < 224 || srcH < 224) ? await encodeFullImageFromViewer() : null;
        if (!encoded && srcW >= 224 && srcH >= 224) {
          encoded = encodeSourceToJpeg(sourceEl, srcW, srcH, MAX_DIM);
          if (!encoded) encoded = encodeSourceToJpeg(sourceEl, srcW, srcH, 640);
        }
      } catch {
        const srcUrl = imgEl ? String(imgEl.currentSrc || imgEl.src || '').trim() : '';
        if (srcUrl) {
          const res = await fetch(srcUrl);
          if (res.ok) {
            const blob = await res.blob();
            const bitmap = await createImageBitmap(blob);
            srcW = bitmap.width || srcW;
            srcH = bitmap.height || srcH;
            if (srcW >= 224 && srcH >= 224) {
              encoded = encodeSourceToJpeg(bitmap, srcW, srcH, MAX_DIM) || encodeSourceToJpeg(bitmap, srcW, srcH, 640);
            }
            try { bitmap.close(); } catch {}
          }
        }
      }
      if (!encoded || !encoded.dataUrl || encoded.sizeBytes > MAX_BYTES) {
        return { ok: false, reason: srcW < 224 || srcH < 224 ? 'full_image_unavailable' : 'image_encode_or_size_failed', debug: viewerDebug };
      }
      return {
        ok: true,
        imageBase64: encoded.dataUrl,
        mimeType: 'image/jpeg',
        width: encoded.width,
        height: encoded.height,
        sizeBytes: encoded.sizeBytes,
      };
    } catch (err) {
      return { ok: false, reason: err?.message || 'image_extract_error' };
    }
  })()`;
}
