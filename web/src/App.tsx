import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/Shell';
import Admin from './pages/Admin';
import Assistant from './pages/Assistant';
import AuthPage from './pages/Auth';
import BillCheck from './pages/BillCheck';
import Compare from './pages/Compare';
import DocumentIntelligence from './pages/DocumentIntelligence';
import Emergency from './pages/Emergency';
import Estimator from './pages/Estimator';
import HospitalDetail from './pages/HospitalDetail';
import Hospitals from './pages/Hospitals';
import JourneyDetail from './pages/JourneyDetail';
import Journeys from './pages/Journeys';
import Landing from './pages/Landing';
import ModelCard from './pages/ModelCard';
import PlanDetail from './pages/PlanDetail';
import Plans from './pages/Plans';
import Profile from './pages/Profile';
import ProviderAgent from './pages/ProviderAgent';
import Reports from './pages/Reports';
import SchemeDetail from './pages/SchemeDetail';
import SchemeMatch from './pages/SchemeMatch';
import Sources from './pages/Sources';

function Shell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  return (
    <AppShell>
      <div key={location.pathname} className="route-view">
        {children}
      </div>
    </AppShell>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path="/admin" element={<Admin />} />
      <Route path="/assistant" element={<Shell><Assistant /></Shell>} />
      <Route path="/estimator" element={<Shell><Estimator /></Shell>} />
      <Route path="/hospitals" element={<Shell><Hospitals /></Shell>} />
      <Route path="/hospitals/:id" element={<Shell><HospitalDetail /></Shell>} />
      <Route path="/emergency" element={<Shell><Emergency /></Shell>} />
      <Route path="/compare" element={<Shell><Compare /></Shell>} />
      <Route path="/bill-check" element={<Shell><BillCheck /></Shell>} />
      <Route path="/plans" element={<Shell><Plans /></Shell>} />
      <Route path="/plans/:id" element={<Shell><PlanDetail /></Shell>} />
      <Route path="/journeys" element={<Shell><Journeys /></Shell>} />
      <Route path="/journeys/:id" element={<Shell><JourneyDetail /></Shell>} />
      <Route path="/schemes" element={<Shell><SchemeMatch /></Shell>} />
      <Route path="/schemes/:slug" element={<Shell><SchemeDetail /></Shell>} />
      <Route path="/reports" element={<Shell><Reports /></Shell>} />
      <Route path="/documents" element={<Shell><DocumentIntelligence /></Shell>} />
      <Route path="/profile" element={<Shell><Profile /></Shell>} />
      <Route path="/provider" element={<Shell><ProviderAgent /></Shell>} />
      <Route path="/sources" element={<Shell><Sources /></Shell>} />
      <Route path="/model-card" element={<Shell><ModelCard /></Shell>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
