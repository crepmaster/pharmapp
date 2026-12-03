/// Non-web platforms (VM tests, mobile): there is no page to annotate.
void writePageAttribute(String name, String value) {}

/// Non-web: nothing to read back.
String? readPageAttribute(String name) => null;
