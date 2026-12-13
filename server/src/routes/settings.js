import { Router } from 'express';
import { allow, requireAuth } from '../auth.js';
import { getSettings, saveSettings } from '../settings.js';

// Thong tin gara: moi nguoi doc (de in hoa don), chi chu gara sua
export const settingsRouter = Router();
settingsRouter.use(requireAuth);
settingsRouter.get('/', (_req, res) => res.json(getSettings()));
settingsRouter.put('/', allow('owner'), (req, res) => {
  saveSettings(req.body || {});
  res.json(getSettings());
});
