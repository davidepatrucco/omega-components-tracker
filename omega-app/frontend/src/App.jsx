import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AuthProvider } from './AuthContext';
import LoginPage from './pages/LoginPage';
import MainLayout from './MainLayout';
import Lavorazioni from './pages/Lavorazioni';
import Commesse from './pages/Commesse';
import DettaglioCommessa from './pages/DettaglioCommessa';
import GestioneUtenti from './pages/GestioneUtenti';
import Notifiche from './pages/Notifiche';
import ViewFiles from './pages/ViewFiles';
import AnagraficaTrattamenti from './pages/AnagraficaTrattamenti';
import Reporting from './pages/Reporting';
import Clienti from './pages/Clienti'; // 2.0
import Documento from './pages/Documento'; // 2.0
import Officina from './pages/Officina'; // 2.0
import Archivio from './pages/Archivio'; // 2.0
import Fatture from './pages/Fatture'; // 2.0

export default function App(){
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/officina/:id" element={<Officina />} />
          <Route path="/" element={<MainLayout />}>
            <Route index element={<Lavorazioni />} />
            <Route path="commesse" element={<Commesse />} />
            <Route path="commesse/:id" element={<DettaglioCommessa />} />
            <Route path="notifiche" element={<Notifiche />} />
            <Route path="report" element={<Reporting />} />
            <Route path="utenti" element={<GestioneUtenti />} />
            <Route path="files" element={<ViewFiles />} />
            <Route path="anagrafiche/trattamenti" element={<AnagraficaTrattamenti />} />
            <Route path="clienti" element={<Clienti />} />
            <Route path="documenti/:id" element={<Documento />} />
            <Route path="archivio" element={<Archivio />} />
            <Route path="fatture" element={<Fatture />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
