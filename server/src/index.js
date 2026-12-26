import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { seedUsers } from './auth.js';
import { authRouter, usersRouter } from './routes/users.js';
import { partsRouter, partnersRouter } from './routes/catalog.js';
import { stockRouter } from './routes/stock.js';
import { ledgerRouter } from './routes/ledger.js';
import { repairsRouter } from './routes/repairs.js';
import { excelRouter } from './routes/excel.js';
import { dashboardRouter } from './routes/dashboard.js';
import { cashRouter } from './routes/cash.js';
import { settingsRouter } from './routes/settings.js';
import { fleetRouter, mechanicsRouter } from './routes/fleet.js';
import { docsRouter } from './routes/docs.js';
import { booksRouter } from './routes/books.js';
import { slipsRouter } from './routes/slips.js';

seedUsers();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

app.use('/api/auth', authRouter);
app.use('/api/users', usersRouter);
app.use('/api/parts', partsRouter);
app.use('/api/partners', partnersRouter);
app.use('/api/stock', stockRouter);
app.use('/api/ledger', ledgerRouter);
app.use('/api/repairs', repairsRouter);
app.use('/api/excel', excelRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/cash', cashRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/mechanics', mechanicsRouter);
app.use('/api/fleet', fleetRouter);
app.use('/api/docs', docsRouter);
app.use('/api/books', booksRouter);
app.use('/api/slips', slipsRouter);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Không tìm thấy API' }));

// Phuc vu giao dien React da build (client/dist)
const dist = path.resolve(import.meta.dirname, '../../client/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(dist, 'index.html')) : next()));
}

// Loi tap trung
app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 400 : 500);
  if (status >= 500) console.error(err);
  let msg = err.message;
  if (status >= 500) msg = 'Lỗi máy chủ, vui lòng thử lại';
  if (err.code === 'LIMIT_FILE_SIZE') msg = 'File quá lớn (tối đa 20MB)';
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Dữ liệu gửi lên không hợp lệ' });
  res.status(status).json({ error: msg });
});

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => console.log(`Gara server đang chạy: http://localhost:${PORT}`));
