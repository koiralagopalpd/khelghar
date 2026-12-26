import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { GamesPortalApp } from './GamesPortalApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <React.StrictMode>
      <GamesPortalApp />
    </React.StrictMode>
  );
}
