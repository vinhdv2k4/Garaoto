import { Router } from 'express';
import multer from 'multer';
import { HttpError, allow, requireAuth } from '../auth.js';
import { cleanXlsxPath } from '../excel/office.js';
import { IMAGE_KINDS, getImage, getSettings, removeImage, saveImage, saveSettings } from '../settings.js';

// Thong tin gara: moi nguoi doc (de in hoa don), chi chu gara sua
export const settingsRouter = Router();
settingsRouter.use(requireAuth);
settingsRouter.get('/', (_req, res) => res.json(getSettings()));
settingsRouter.put('/', allow('owner'), (req, res) => {
  const body = { ...(req.body || {}) };
  if (body.invoice_book_path !== undefined) body.invoice_book_path = cleanXlsxPath(body.invoice_book_path);
  if (body.stock_book_path !== undefined) body.stock_book_path = cleanXlsxPath(body.stock_book_path);
  saveSettings(body);
  res.json(getSettings());
});

// ----- Logo / ma QR in tren phieu sua chua (Excel) -----
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const kindParam = (k) => {
  if (!IMAGE_KINDS.includes(k)) throw new HttpError(404, 'Không có loại ảnh này');
  return k;
};

settingsRouter.get('/image/:kind', (req, res) => {
  const img = getImage(kindParam(req.params.kind));
  if (!img) throw new HttpError(404, 'Chưa có ảnh');
  res.setHeader('Content-Type', `image/${img.extension}`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(img.buffer);
});

settingsRouter.post('/image/:kind', allow('owner'), upload.single('file'), (req, res) => {
  const kind = kindParam(req.params.kind);
  const buf = req.file?.buffer;
  if (!buf?.length) throw new HttpError(400, 'Chưa chọn ảnh');
  // Excel chi nhan PNG / JPEG: nhan dien theo noi dung file, khong tin duoi file
  const ext = buf[0] === 0x89 && buf[1] === 0x50 ? 'png' : buf[0] === 0xff && buf[1] === 0xd8 ? 'jpeg' : null;
  if (!ext) throw new HttpError(400, 'Chỉ nhận ảnh PNG hoặc JPG');
  saveImage(kind, buf, ext);
  res.json(getSettings());
});

settingsRouter.delete('/image/:kind', allow('owner'), (req, res) => {
  removeImage(kindParam(req.params.kind));
  res.json(getSettings());
});
