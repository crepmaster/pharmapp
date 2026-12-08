import 'dart:js_interop';
import 'dart:js_interop_unsafe';

// SDK libraries only (`dart:js_interop`, `dart:js_interop_unsafe`): no new
// package dependency. Written without extension types because the package
// language version (sdk >=3.1.0) predates them.

JSObject? get _documentElement {
  final document = globalContext.getProperty<JSObject?>('document'.toJS);
  return document?.getProperty<JSObject?>('documentElement'.toJS);
}

/// Sets `name=value` on `document.documentElement` (`<html>`).
void writePageAttribute(String name, String value) {
  _documentElement?.callMethod<JSAny?>(
      'setAttribute'.toJS, name.toJS, value.toJS);
}

/// Reads an attribute back from `document.documentElement`.
String? readPageAttribute(String name) => _documentElement
    ?.callMethod<JSString?>('getAttribute'.toJS, name.toJS)
    ?.toDart;
