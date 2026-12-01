import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { I18nProvider, useI18n } from './lib/i18n';
import { PrefsProvider } from './lib/prefs';
import { rpc } from './lib/api';
import { getPending, removePending, useOnline } from './lib/offline';
import { StaffShell, StudentShell } from './components/Shell';
import { useBranding } from './components/Brand';
import { PageLoader } from './components/ui';
import Welcome from './pages/public/Welcome';
import Login from './pages/public/Login';
import StudentHome from './pages/student/Home';
import Station from './pages/student/Station';
import Scan from './pages/student/Scan';
import PassportPage from './pages/student/Passport';
import MapPage from './pages/student/MapPage';
import Achievements from './pages/student/Achievements';

const Verify = lazy(() => import('./pages/public/Verify'));
const CertificatePage = lazy(() => import('./pages/student/CertificatePage'));
const History = lazy(() => import('./pages/student/History'));
const Leaderboard = lazy(() => import('./pages/student/Leaderboard'));
const Dashboard = lazy(() => import('./pages/staff/Dashboard'));
const StudentDetail = lazy(() => import('./pages/staff/StudentDetail'));
const Reports = lazy(() => import('./pages/staff/Reports'));
const Users = lazy(() => import('./pages/admin/Users'));
const Classes = lazy(() => import('./pages/admin/Classes'));
const Events = lazy(() => import('./pages/admin/Events'));
const Countries = lazy(() => import('./pages/admin/Countries'));
const Stations = lazy(() => import('./pages/admin/Stations'));
const ActivityBuilder = lazy(() => import('./pages/admin/ActivityBuilder'));
const AchievementsAdmin = lazy(() => import('./pages/admin/AchievementsAdmin'));
const Teams = lazy(() => import('./pages/admin/Teams'));
const Settings = lazy(() => import('./pages/admin/Settings'));
const Audit = lazy(() => import('./pages/admin/Audit'));
const LiveScreen = lazy(() => import('./pages/live/LiveScreen'));
const DeparturesBoard = lazy(() => import('./pages/live/DeparturesBoard'));
const Flights = lazy(() => import('./pages/admin/Flights'));

/** QR codes encode https://<site>/scan/<token>; this forwards to the student station page (login first if needed). */
function ScanRedirect() {
  const { token = '' } = useParams();
  return <Navigate to={`/s/station/${encodeURIComponent(token)}`} replace />;
}

/** Sends answers that were saved while offline once the connection returns (server de-duplicates by submission id). */
function PendingSync() {
  const online = useOnline();
  const { profile } = useAuth();
  useEffect(() => {
    if (!online || profile?.role !== 'student') return;
    (async () => {
      for (const p of getPending()) {
        try {
          await rpc('submit_attempt', { p_attempt_id: p.attemptId, p_answers: p.answers, p_client_submission_id: p.clientSubmissionId });
          removePending(p.attemptId);
        } catch (e) {
          const code = (e as { code?: string }).code;
          if (code && code !== 'network') removePending(p.attemptId); // closed/expired attempt: nothing more to send
        }
      }
    })();
  }, [online, profile]);
  return null;
}

/** Language: the user's own choice, else their profile preference, else the school default set by the admin. */
function LanguageFromProfile() {
  const { profile } = useAuth();
  const { setLang } = useI18n();
  const branding = useBranding();
  useEffect(() => {
    if (localStorage.getItem('ajyal.lang')) return;
    setLang(profile?.preferred_language ?? branding.default_language, false);
  }, [profile, branding.default_language, setLang]);
  return null;
}

function NotFound() {
  const nav = useNavigate();
  useEffect(() => { nav('/', { replace: true }); }, [nav]);
  return null;
}

export default function App() {
  return (
    <PrefsProvider>
      <I18nProvider>
        <AuthProvider>
          <BrowserRouter>
            <PendingSync />
            <LanguageFromProfile />
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/" element={<Welcome />} />
                <Route path="/login" element={<Login />} />
                <Route path="/verify" element={<Verify />} />
                <Route path="/verify/:code" element={<Verify />} />
                <Route path="/scan/:token" element={<ScanRedirect />} />
                <Route path="/live" element={<LiveScreen />} />
                <Route path="/live/board" element={<DeparturesBoard />} />
                <Route path="/live/board/:eventId" element={<DeparturesBoard />} />
                <Route path="/live/:eventId" element={<LiveScreen />} />
                <Route path="/s" element={<StudentShell />}>
                  <Route index element={<StudentHome />} />
                  <Route path="passport" element={<PassportPage />} />
                  <Route path="map" element={<MapPage />} />
                  <Route path="scan" element={<Scan />} />
                  <Route path="station/:code" element={<Station />} />
                  <Route path="achievements" element={<Achievements />} />
                  <Route path="certificate" element={<CertificatePage />} />
                  <Route path="history" element={<History />} />
                  <Route path="leaderboard" element={<Leaderboard />} />
                </Route>
                <Route path="/t" element={<StaffShell role="teacher" />}>
                  <Route index element={<Dashboard />} />
                  <Route path="students/:id" element={<StudentDetail />} />
                  <Route path="reports" element={<Reports />} />
                </Route>
                <Route path="/a" element={<StaffShell role="admin" />}>
                  <Route index element={<Dashboard />} />
                  <Route path="students" element={<Users role="student" />} />
                  <Route path="students/:id" element={<StudentDetail />} />
                  <Route path="teachers" element={<Users role="teacher" />} />
                  <Route path="classes" element={<Classes />} />
                  <Route path="events" element={<Events />} />
                  <Route path="countries" element={<Countries />} />
                  <Route path="stations" element={<Stations />} />
                  <Route path="activities/:stationId" element={<ActivityBuilder />} />
                  <Route path="achievements" element={<AchievementsAdmin />} />
                  <Route path="teams" element={<Teams />} />
                  <Route path="flights" element={<Flights />} />
                  <Route path="reports" element={<Reports />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="audit" element={<Audit />} />
                </Route>
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AuthProvider>
      </I18nProvider>
    </PrefsProvider>
  );
}
