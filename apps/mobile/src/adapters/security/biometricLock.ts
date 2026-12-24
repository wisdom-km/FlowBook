import * as LocalAuthentication from "expo-local-authentication";

export interface BiometricPort {
  isAvailable(): Promise<boolean>;
  authenticate(reason: string): Promise<boolean>;
}

export function createExpoBiometric(): BiometricPort {
  return {
    async isAvailable(): Promise<boolean> {
      const hardware = await LocalAuthentication.hasHardwareAsync();
      if (!hardware) {
        return false;
      }
      return LocalAuthentication.isEnrolledAsync();
    },
    async authenticate(reason: string): Promise<boolean> {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: reason,
        cancelLabel: "取消",
        disableDeviceFallback: false,
      });
      return result.success;
    },
  };
}
