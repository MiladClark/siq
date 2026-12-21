export function audioDeviceOptions(devices: MediaDeviceInfo[], fallback: "Mic" | "Speaker") {
  return [
    { value: "", label: "System Default", badge: "Auto" },
    ...devices.filter((device) => device.deviceId).map((device, index) => ({
      value: device.deviceId,
      // Chromium appends the USB vendor and product IDs after the model name.
      label: device.label.trim().replace(/\s*\([\da-f]{4}:[\da-f]{4}\)$/i, "") || `${fallback} ${index + 1}`,
    })),
  ];
}
