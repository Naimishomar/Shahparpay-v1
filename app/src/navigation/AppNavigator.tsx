import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createStackNavigator, TransitionPresets, CardStyleInterpolators } from '@react-navigation/stack';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { palettes } from '../theme/colors';
import { MainLayout } from '@/components/layout/MainLayout';
import { LoginScreen } from '@/screens/auth/LoginScreen';
import { LandingScreen } from '@/screens/auth/LandingScreen';
import { AccountPendingScreen } from '@/screens/auth/AccountPendingScreen';
import { DashboardScreen } from '@/screens/retailer/DashboardScreen';
import { AepsScreen } from '@/screens/retailer/AepsScreen';
import { AepsSettlementScreen } from '@/screens/retailer/AepsSettlementScreen';
import { UpiCashWithdrawalScreen } from '@/screens/retailer/UpiCashWithdrawalScreen';
import { CommissionSlabScreen } from '@/screens/retailer/CommissionSlabScreen';
import { PanCardScreen } from '@/screens/retailer/PanCardScreen';
import { LeadGenerationScreen } from '@/screens/retailer/LeadGenerationScreen';
import { ItrScreen } from '@/screens/retailer/ItrScreen';
import { DmtScreen } from '@/screens/retailer/DmtScreen';
import { MatmScreen } from '@/screens/retailer/MatmScreen';
import { RechargeScreen } from '@/screens/retailer/RechargeScreen';
import { BbpsScreen } from '@/screens/retailer/BbpsScreen';
import { BbpsServiceScreen } from '@/screens/retailer/BbpsServiceScreen';
import { FundRequestScreen } from '@/screens/retailer/FundRequestScreen';
import { AddMoneyScreen } from '@/screens/retailer/AddMoneyScreen';
import { BiometricSupportScreen } from '@/screens/retailer/BiometricSupportScreen';
import { PipeStatusScreen } from '@/screens/retailer/PipeStatusScreen';
import { PaysprintWalletScreen } from '@/screens/retailer/PaysprintWalletScreen';
import { ProfileScreen } from '@/screens/retailer/ProfileScreen';
import { KycStatusScreen } from '@/screens/retailer/KycStatusScreen';
import { AdminPortalScreen } from '@/screens/admin/AdminPortalScreen';
import { DistributorPortalScreen } from '@/screens/distributor/DistributorPortalScreen';
import { RetailersScreen } from '@/screens/distributor/RetailersScreen';
import { ServicesScreen } from '@/screens/ServicesScreen';
import { SupportScreen } from '@/screens/SupportScreen';
import { NotificationsScreen } from '@/screens/NotificationsScreen';
import { ReportsScreen } from '@/screens/ReportsScreen';
import { AppSplashScreen } from '@/screens/AppSplashScreen';
import { withServiceGate } from '@/components/ServiceGate';
import {
  AepsReport,
  CashDepositReport,
  DmtReport,
  RechargeReport,
  BbpsReport,
  CollectReport,
  ItrReport,
  PanReport,
  PayoutReport,
  LeadReport,
  WalletLedgerReport,
  LedgerReport,
} from '@/screens/reports';

const Stack = createStackNavigator();

// Every authenticated screen renders inside MainLayout (header + sidebar).
// Cached so the wrapper identity is stable and screens are not remounted.
const layoutCache = new Map<React.ComponentType<any>, React.ComponentType<any>>();
const withLayout = (Screen: React.ComponentType<any>) => {
  let wrapped = layoutCache.get(Screen);
  if (!wrapped) {
    wrapped = (props: any) => {
      // Subscribing here (not just in MainLayout) is what re-renders the screen
      // on a theme switch: react-navigation keeps the child element identity
      // stable, so the theme must be consumed by the screen component itself.
      useTheme();
      return (
        <MainLayout>
          <Screen {...props} />
        </MainLayout>
      );
    };
    wrapped.displayName = `WithLayout(${Screen.displayName || Screen.name || 'Screen'})`;
    layoutCache.set(Screen, wrapped);
  }
  return wrapped;
};

// Reachable from the header bell, which every authenticated screen carries.
const COMMON_SCREENS: [string, React.ComponentType<any>][] = [
  ['Notifications', NotificationsScreen],
  ['Support', SupportScreen],
];

// Every report route, shared by all three roles.
const REPORT_SCREENS: [string, React.ComponentType<any>][] = [
  ['Reports', ReportsScreen],
  ['WalletLedgerReport', WalletLedgerReport],
  ['LedgerReport', LedgerReport],
  ['AepsReport', AepsReport],
  ['CashDepositReport', CashDepositReport],
  ['DmtReport', DmtReport],
  ['PayoutReport', PayoutReport],
  ['RechargeReport', RechargeReport],
  ['BbpsReport', BbpsReport],
  ['CollectReport', CollectReport],
  ['PanReport', PanReport],
  ['ItrReport', ItrReport],
  ['LeadReport', LeadReport],
];

// Route names must match `route` in SERVICE_ITEMS / REPORT_ITEMS (src/constants).
const RETAILER_SCREENS: [string, React.ComponentType<any>][] = ([
  ['Dashboard', DashboardScreen],
  ['Services', ServicesScreen],
  ...REPORT_SCREENS,
  ['AEPS', AepsScreen],
  ['AepsSettlement', AepsSettlementScreen],
  ['UpiCashWithdrawal', UpiCashWithdrawalScreen],
  ['CommissionSlab', CommissionSlabScreen],
  ['PAN', PanCardScreen],
  ['LeadGeneration', LeadGenerationScreen],
  ['ITR', ItrScreen],
  ['DMT', DmtScreen],
  ['MATM', MatmScreen],
  ['Recharge', RechargeScreen],
  ['BBPS', BbpsScreen],
  ['BbpsService', BbpsServiceScreen],
  ['FundRequest', FundRequestScreen],
  ['AddMoney', AddMoneyScreen],
  ['BiometricSupport', BiometricSupportScreen],
  ['PipeStatus', PipeStatusScreen],
  ['PaysprintWallet', PaysprintWalletScreen],
  ['Profile', ProfileScreen],
  ['KycStatus', KycStatusScreen],
  ...COMMON_SCREENS,
] as [string, React.ComponentType<any>][]).map(([name, Screen]): [string, React.ComponentType<any>] => [name, withServiceGate(name, Screen)]);

const ADMIN_SCREENS: [string, React.ComponentType<any>][] = [
  ['AdminPortal', AdminPortalScreen],
  ['Profile', ProfileScreen],
  // Admin support and transactions live inside the AdminPortal drawer.
  // Keep notifications here for the shared header bell.
  ['Notifications', NotificationsScreen],
];

const DISTRIBUTOR_SCREENS: [string, React.ComponentType<any>][] = [
  ['DistributorPortal', DistributorPortalScreen],
  ['DistributorRetailers', RetailersScreen],
  ['Profile', ProfileScreen],
  ...COMMON_SCREENS,
  ...REPORT_SCREENS,
];

const PROFILE_DRAWER = {
  gestureDirection: 'horizontal-inverted' as const,
  cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
};

const buildNavigator = (
  screens: [string, React.ComponentType<any>][],
  background: string,
  initialRoute?: string
) => (
  <Stack.Navigator
    // A splash shortcut opens its service first; back from it lands on Home.
    initialRouteName={initialRoute && screens.some(([name]) => name === initialRoute) ? initialRoute : undefined}
    screenOptions={{
      headerShown: false,
      gestureEnabled: true,
      // Android's stack default is ScaleFromCenterAndroid, which zooms each
      // screen out of the middle of the display. A horizontal slide keeps
      // spatial continuity — forward moves left, back moves right — and reads
      // as navigation rather than as a modal popping open.
      ...TransitionPresets.SlideFromRightIOS,
      // flex/overflow: on web @react-navigation/stack otherwise lets the card
      // grow past the viewport and hands scrolling to document.body, which
      // Expo's reset has set to overflow:hidden. No-op on native.
      cardStyle: { backgroundColor: background, flex: 1, overflow: 'hidden' },
    }}
  >
    {screens.map(([name, Screen]) => (
      <Stack.Screen
        key={name}
        name={name}
        component={withLayout(Screen)}
        // Profile slides in from the left over the whole screen — BHIM's side
        // drawer — and swipes back out the same way.
        options={name === 'Profile' ? PROFILE_DRAWER : undefined}
      />
    ))}
  </Stack.Navigator>
);

/** Floats over every screen while the admin is signed in as someone else. */
const ImpersonationBar: React.FC = () => {
  const { impersonatedBy, user, stopImpersonation } = useAuth();
  const insets = useSafeAreaInsets();
  if (!impersonatedBy) return null;
  return (
    <View style={{ position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 72, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#F59E0B', borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12 }}>
      <Text style={{ flex: 1, color: '#000', fontSize: 12, fontWeight: '600' }} numberOfLines={2}>
        Signed in as {user?.name} ({user?.role}). Everything is logged.
      </Text>
      <Pressable onPress={stopImpersonation} accessibilityRole="button" style={{ backgroundColor: '#000', borderRadius: 10, paddingVertical: 6, paddingHorizontal: 10 }}>
        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Back to admin</Text>
      </Pressable>
    </View>
  );
};

export const AppNavigator: React.FC = () => {
  const [showSplash, setShowSplash] = React.useState(true);
  const [startRoute, setStartRoute] = React.useState<string | undefined>();
  const { user, token, isInitializing } = useAuth();
  const { resolvedTheme } = useTheme();
  const palette = palettes[resolvedTheme];

  if (showSplash) {
    return (
      <AppSplashScreen
        onFinish={(route) => {
          setStartRoute(route);
          setShowSplash(false);
        }}
      />
    );
  }

  const navTheme = {
    ...(resolvedTheme === 'dark' ? DarkTheme : DefaultTheme),
    colors: {
      ...(resolvedTheme === 'dark' ? DarkTheme : DefaultTheme).colors,
      background: palette.background,
      card: palette.card,
      text: palette.foreground,
      border: palette.border,
      primary: palette.primary,
    },
  };

  if (isInitializing) return null;

  const screens =
    !token ? null
    : user?.role === 'admin' ? ADMIN_SCREENS
    : user?.role === 'distributor' ? DISTRIBUTOR_SCREENS
    // A self-signed-up retailer waits for an admin; missing status = approved.
    : user?.verificationStatus === 'pending' || user?.verificationStatus === 'rejected' ? null
    : RETAILER_SCREENS;
  // Outside MainLayout: its header and menu call retailer APIs that answer 403 until approved.
  const pending = !!token && !screens;

  return (
    <View style={{ flex: 1 }}>
    {/* Keyed by account: switching to a signed-in-as user starts a fresh stack. */}
    <NavigationContainer key={`${user?.role}:${user?._id ?? user?.id}`} theme={navTheme}>
      {screens ? (
        buildNavigator(screens, palette.background, startRoute)
      ) : (
        <Stack.Navigator
          screenOptions={{
            headerShown: false,
            gestureEnabled: false,
            cardStyle: { backgroundColor: palette.background, flex: 1, overflow: 'hidden' },
          }}
        >
          {pending ? (
            <Stack.Screen name="AccountPending" component={AccountPendingScreen} />
          ) : (
            <>
              <Stack.Screen name="Login" component={LoginScreen} />
              <Stack.Screen name="Landing" component={LandingScreen} />
            </>
          )}
        </Stack.Navigator>
      )}
    </NavigationContainer>
    <ImpersonationBar />
    </View>
  );
};

export default AppNavigator;
