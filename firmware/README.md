# Fullness sensor (ESP32 + ultrasonic)

1. In BinBuddy (admin mode on): Bin map > tap the bin > **Calibrate and levels** > **Device** tab > **Add sensor**. Copy the 64-character device key (shown once).
2. Open `firmware/binbuddy_sensor/binbuddy_sensor.ino` in the Arduino IDE (ESP32 board support installed). Fill in Wi-Fi, project URL, publishable key (both are in `js/config.js`) and the device key. Wire it as described at the top of the file, upload, open the Serial Monitor (115200). You should see `HTTP 200` every 30 seconds.
3. Back in BinBuddy: **Calibrate** tab. Empty the can, tap **Set as empty**. Optionally fill it to the line you call full and tap **Set as full** (or type the distances).
4. **Levels** tab: drag the markers to decide what counts as Empty / Normal / Getting full / Full.

Tips: mount the sensor flat in the lid, away from the walls (the beam is a cone); keep it 5 cm or more above the highest trash; HC-SR04 is not waterproof (use a JSN-SR04T outdoors); one sensor per bin.
