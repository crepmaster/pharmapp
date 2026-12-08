/// L8b — runtime identity of the Firebase app actually initialised.
///
/// After `Firebase.initializeApp`, the app writes the project id of the
/// initialised app on `<html data-firebase-project-id="...">`. A headless
/// browser reads it with
/// `document.documentElement.dataset.firebaseProjectId` and the deploy
/// `verify` phase compares it with `build-info.json`. The file alone only
/// attests what the build script passed; this attests what the app uses.
library page_identity;

import 'page_identity/page_identity_stub.dart'
    if (dart.library.js_interop) 'page_identity/page_identity_web.dart'
    as impl;

/// Attribute name on `document.documentElement`
/// (`dataset.firebaseProjectId` in JS).
const String kFirebaseProjectIdAttribute = 'data-firebase-project-id';

/// Exposes [projectId] on the page. No-op outside the web.
void exposeFirebaseProjectId(String projectId) =>
    impl.writePageAttribute(kFirebaseProjectIdAttribute, projectId);

/// Reads the exposed project id back (web only; `null` elsewhere).
String? readExposedFirebaseProjectId() =>
    impl.readPageAttribute(kFirebaseProjectIdAttribute);
