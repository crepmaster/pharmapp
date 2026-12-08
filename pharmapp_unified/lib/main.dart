import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:pharmapp_shared/config/firebase_bootstrap.dart';
import 'navigation/role_router.dart';
import 'blocs/unified_auth_bloc.dart';
import 'screens/landing/app_selection_screen.dart';

// Step 3 / L8 — one Firebase init for staging, prod and the emulator,
// parameterised only by `--dart-define`s (see
// `pharmapp_shared/config/firebase_init_config.dart`):
//   PHARMAPP_FIREBASE_PROJECT_ID / _API_KEY / _APP_ID / _SENDER_ID (no
//   default; an empty one refuses to start), USE_EMULATOR=true as an explicit
//   third branch (still requires PHARMAPP_FIREBASE_PROJECT_ID), SANDBOX_UX for
//   demo behaviour only. `firebase_options.dart` is no longer imported.
void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final configError = await initializeFirebaseForBuild();
  if (configError != null) {
    runApp(FirebaseConfigErrorApp(error: configError));
    return;
  }

  runApp(const PharmAppUnified());
}

class PharmAppUnified extends StatelessWidget {
  const PharmAppUnified({super.key});

  @override
  Widget build(BuildContext context) {
    return MultiBlocProvider(
      providers: [
        BlocProvider(
          create: (context) => UnifiedAuthBloc()..add(CheckAuthStatus()),
        ),
        // DeliveryBloc removed from global providers - now only created for courier users
        // This prevents pharmacy/admin users from triggering courier-specific Firestore queries
      ],
      child: MaterialApp(
        title: 'PharmApp - Medicine Exchange Platform',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(
            seedColor: Colors.blue,
            brightness: Brightness.light,
          ),
          textTheme: GoogleFonts.interTextTheme(),
          useMaterial3: true,
          appBarTheme: AppBarTheme(
            backgroundColor: Colors.white,
            foregroundColor: Colors.grey.shade800,
            elevation: 0,
            titleTextStyle: GoogleFonts.inter(
              fontSize: 20,
              fontWeight: FontWeight.w600,
              color: Colors.grey.shade800,
            ),
          ),
          cardTheme: CardThemeData(
            elevation: 2,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
          elevatedButtonTheme: ElevatedButtonThemeData(
            style: ElevatedButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 16),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(8),
              ),
            ),
          ),
        ),
        home: BlocBuilder<UnifiedAuthBloc, UnifiedAuthState>(
          builder: (context, state) {
            if (state is AuthLoading) {
              return const Scaffold(
                body: Center(
                  child: CircularProgressIndicator(),
                ),
              );
            }

            if (state is Authenticated) {
              // Auto-route to appropriate dashboard based on user role
              return RoleRouter(
                userType: state.userType,
                userData: state.userData,
              );
            }

            // Show app selection landing page (choose pharmacy or courier)
            return const AppSelectionScreen();
          },
        ),
      ),
    );
  }
}
