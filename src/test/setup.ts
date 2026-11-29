// src/test/setup.ts
import '@testing-library/jest-dom';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

// La sonda que tria l'adreça del worker (services/workerBase.ts) no surt a internet a les proves: l'adreça principal
// sempre respon. workerBase.test.ts en controla el resultat.
vi.mock('../services/workerReachability', () => ({ isWorkerReachable: vi.fn(async () => true) }));

// Força la neteja del DOM després de cada test per assegurar
// que un test no afecti al següent (evita "fantasmes" de la UI).
afterEach(() => {
  cleanup();
});