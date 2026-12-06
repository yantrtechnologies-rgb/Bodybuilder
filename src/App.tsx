import { useEffect } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from './lib/ctx';
import { onAppLink } from './lib/native';
import type { Role } from './lib/types';
import { Loading } from './components/ui';
import Layout from './components/Layout';
import Landing from './pages/Landing';
import Login, { ResetPassword } from './pages/Login';
import Register from './pages/Register';
import GymPublic from './pages/GymPublic';
import Checkin from './pages/Checkin';
import InvoiceView from './pages/InvoiceView';
import Platform from './pages/Platform';
import Dashboard from './pages/admin/Dashboard';
import Members from './pages/admin/Members';
import Billing from './pages/admin/Billing';
import Leads from './pages/admin/Leads';
import AttendancePage from './pages/admin/Attendance';
import Workouts from './pages/admin/Workouts';
import DailyLogs from './pages/admin/DailyLogs';
import WeightManagement from './pages/admin/Weight';
import Reports from './pages/admin/Reports';
import Reminders from './pages/admin/Reminders';
import SettingsPage from './pages/admin/Settings';
import Classes from './pages/admin/Classes';
import Training from './pages/admin/Training';
import Shop from './pages/admin/Shop';
import Finance from './pages/admin/Finance';
import Equipment from './pages/admin/Equipment';
import Marketing from './pages/admin/Marketing';
import AnalyticsPage from './pages/admin/Analytics';
import MemberClasses from './pages/member/Classes';
import MemberTraining from './pages/member/Training';
import Gyms from './pages/Gyms';
import MemberHome from './pages/member/Home';
import MemberPayments from './pages/member/Payments';
import MemberActivity from './pages/member/Activity';
import MemberWeight from './pages/member/Weight';
import MemberWorkouts from './pages/member/Workouts';
import MemberProfile from './pages/member/Profile';

type Area = 'platform' | 'staff' | 'member';
export const areaOf = (role: Role): Area => (role === 'super_admin' ? 'platform' : role === 'member' ? 'member' : 'staff');
export const homeFor = (role: Role) => (role === 'super_admin' ? '/platform' : role === 'member' ? '/me' : role === 'trainer' ? '/members' : '/dashboard');

function Protected({ area, bare }: { area?: Area; bare?: boolean }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div className="min-h-dvh"><Loading /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (area && areaOf(user.role) !== area) return <Navigate to={homeFor(user.role)} replace />;
  return bare ? <Outlet /> : <Layout><Outlet /></Layout>;
}

export default function App() {
  // The Android / iOS app only: open a link that started or re-opened the app (entrance QR, reset link, payment return).
  const navigate = useNavigate();
  useEffect(() => onAppLink((path) => navigate(path)), [navigate]);
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/reset" element={<ResetPassword />} />
      <Route path="/g/:slug" element={<GymPublic />} />
      <Route path="/gyms" element={<Gyms />} />

      <Route element={<Protected area="platform" />}>
        <Route path="/platform" element={<Platform />} />
      </Route>

      <Route element={<Protected area="staff" />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/members" element={<Members />} />
        <Route path="/leads" element={<Leads />} />
        <Route path="/attendance" element={<AttendancePage />} />
        <Route path="/billing" element={<Billing />} />
        <Route path="/workouts" element={<Workouts />} />
        <Route path="/logs" element={<DailyLogs />} />
        <Route path="/weight" element={<WeightManagement />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/reminders" element={<Reminders />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/classes" element={<Classes />} />
        <Route path="/training" element={<Training />} />
        <Route path="/shop" element={<Shop />} />
        <Route path="/finance" element={<Finance />} />
        <Route path="/equipment" element={<Equipment />} />
        <Route path="/marketing" element={<Marketing />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
      </Route>

      <Route element={<Protected area="member" />}>
        <Route path="/me" element={<MemberHome />} />
        <Route path="/me/payments" element={<MemberPayments />} />
        <Route path="/me/activity" element={<MemberActivity />} />
        <Route path="/me/weight" element={<MemberWeight />} />
        <Route path="/me/workouts" element={<MemberWorkouts />} />
        <Route path="/me/profile" element={<MemberProfile />} />
        <Route path="/me/classes" element={<MemberClasses />} />
        <Route path="/me/training" element={<MemberTraining />} />
      </Route>

      {/* Signed-in pages without the app chrome */}
      <Route element={<Protected bare />}>
        <Route path="/invoice/:id" element={<InvoiceView />} />
        <Route path="/checkin/:token" element={<Checkin />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
