/*
  BinBuddy fullness sensor: ESP32 + ultrasonic distance sensor (HC-SR04 / JSN-SR04T).
  Mount the sensor in the lid, pointing straight down at the trash.
  Every REPORT_EVERY_MS it measures the distance (median of 9 readings), connects to Wi-Fi if needed and sends it to BinBuddy.

  Wiring (default pins, change below if you like):
    Sensor VCC  -> ESP32 VIN / 5V          Sensor GND  -> ESP32 GND
    Sensor TRIG -> GPIO 5
    Sensor ECHO -> GPIO 18  THROUGH a voltage divider (ECHO is 5 V, ESP32 pins are 3.3 V):
                   ECHO -- 1 kOhm --+-- GPIO 18
                                    |
                                  2 kOhm
                                    |
                                   GND
    (3.3 V-safe sensors such as HC-SR04P / RCWL-1601 do not need the divider.)

  Libraries: none to install (uses the ESP32 Arduino core). Board: "ESP32 Dev Module".
  UNTESTED here: compile it, open the Serial Monitor at 115200 and watch for "HTTP 200".
*/
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>

// ======== EDIT THESE ========
const char* WIFI_SSID    = "YOUR_WIFI_NAME";
const char* WIFI_PASS    = "YOUR_WIFI_PASSWORD";
const char* SUPABASE_URL = "https://YOUR-PROJECT.supabase.co";        // same as js/config.js
const char* SUPABASE_KEY = "YOUR_PUBLISHABLE_KEY";                     // same key as js/config.js
const char* DEVICE_KEY   = "PASTE_THE_64_CHARACTER_KEY_FROM_BINBUDDY"; // BinBuddy > bin > Calibrate and levels > Device
const int TRIG_PIN = 5;
const int ECHO_PIN = 18;
const unsigned long REPORT_EVERY_MS = 30000;   // 30 s is plenty for a trash can
// ============================

float readOnceCm() {
  digitalWrite(TRIG_PIN, LOW);  delayMicroseconds(3);
  digitalWrite(TRIG_PIN, HIGH); delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);
  unsigned long us = pulseIn(ECHO_PIN, HIGH, 30000UL);   // give up after 30 ms (about 5 m)
  if (us == 0) return -1;
  return us * 0.0343f / 2.0f;                            // speed of sound ~343 m/s at 20 C
}

float readMedianCm() {
  float v[9]; int n = 0;
  for (int i = 0; i < 9; i++) {
    float x = readOnceCm();
    if (x > 2.0f && x < 500.0f) v[n++] = x;
    delay(60);
  }
  if (n < 4) return -1;                                  // too many failed readings
  for (int i = 1; i < n; i++) { float k = v[i]; int j = i - 1; while (j >= 0 && v[j] > k) { v[j + 1] = v[j]; j--; } v[j + 1] = k; }
  return v[n / 2];
}

bool connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return true;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) delay(250);
  return WiFi.status() == WL_CONNECTED;
}

bool sendReading(float cm) {
  WiFiClientSecure client;
  client.setInsecure();   // simple: skips certificate checking. For a stricter setup pin the Supabase root CA with client.setCACert().
  HTTPClient http;
  String url = String(SUPABASE_URL) + "/rest/v1/rpc/sensor_report";
  if (!http.begin(client, url)) return false;
  http.addHeader("apikey", SUPABASE_KEY);
  http.addHeader("Content-Type", "application/json");
  String body = String("{\"p_key\":\"") + DEVICE_KEY + "\",\"p_cm\":" + String(cm, 1) + "}";
  int code = http.POST(body);
  Serial.printf("HTTP %d  (%.1f cm)\n", code, cm);
  if (code < 0 || code >= 300) Serial.println(http.getString());   // 400/401 text explains: bad_key, bad_reading ...
  http.end();
  return code >= 200 && code < 300;
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  digitalWrite(TRIG_PIN, LOW);
}

unsigned long lastReport = 0;
bool first = true;

void loop() {
  if (first || millis() - lastReport >= REPORT_EVERY_MS) {
    first = false;
    lastReport = millis();
    float cm = readMedianCm();
    if (cm < 0) { Serial.println("No echo: check wiring and that nothing blocks the sensor."); }
    else if (!connectWifi()) { Serial.println("Wi-Fi not connected."); }
    else { sendReading(cm); }
  }
  delay(200);
}
