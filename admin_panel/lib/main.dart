import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:pharmapp_shared/config/firebase_bootstrap.dart';
import 'blocs/admin_auth_bloc.dart';
import 'screens/admin_login_screen.dart';
import 'screens/admin_dashboard_screen.dart';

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

  runApp(const AdminPanelApp());
}

class AdminPanelApp extends StatelessWidget {
  const AdminPanelApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'NoWasteMed Admin Panel',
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
        inputDecorationTheme: InputDecorationTheme(
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
          ),
          filled: true,
          fillColor: Colors.grey.shade50,
        ),
        elevatedButtonTheme: ElevatedButtonThemeData(
          style: ElevatedButton.styleFrom(
            padding: const EdgeInsets.symmetric(
              horizontal: 24,
              vertical: 16,
            ),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
            ),
          ),
        ),
      ),
      home: BlocProvider(
        create: (context) => AdminAuthBloc()..add(AdminAuthStarted()),
        child: const AdminAuthWrapper(),
      ),
    );
  }
}

class AdminAuthWrapper extends StatelessWidget {
  const AdminAuthWrapper({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<AdminAuthBloc, AdminAuthState>(
      builder: (context, state) {
        if (state is AdminAuthInitial || state is AdminAuthLoading) {
          return const Scaffold(
            body: Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  CircularProgressIndicator(),
                  SizedBox(height: 16),
                  Text('Initializing admin panel...'),
                ],
              ),
            ),
          );
        }

        if (state is AdminAuthAuthenticated) {
          return const AdminDashboardScreen();
        }

        return const AdminLoginScreen();
      },
    );
  }
}
