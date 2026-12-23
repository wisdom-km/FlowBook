import { Text, View } from "react-native";
import { AppErrorBoundary } from "./src/ui/AppErrorBoundary";

export default function App() {
  return (
    <AppErrorBoundary>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Text>FlowBook</Text>
      </View>
    </AppErrorBoundary>
  );
}
