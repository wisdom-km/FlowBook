import { Component, type ReactNode } from "react";
import { Text, View } from "react-native";
import {
  RENDER_FAILURE_MESSAGE,
  formatRenderFailure,
  renderFailureLogFields,
} from "@flowbook/core";
import type { AppLogger } from "@flowbook/core";

interface AppErrorBoundaryProps {
  readonly children: ReactNode;
  readonly logger?: AppLogger;
}

interface AppErrorBoundaryState {
  readonly requestId: string | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { requestId: null };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { requestId: formatRenderFailure(Date.now()).requestId };
  }

  override componentDidCatch(error: Error): void {
    const requestId = this.state.requestId;
    const logger = this.props.logger;
    if (requestId === null || logger === undefined) {
      return;
    }
    const errorName = error instanceof Error ? error.name : "";
    logger.error("ui_render_failed", requestId, "mobile.ui", renderFailureLogFields(errorName));
  }

  override render(): ReactNode {
    const requestId = this.state.requestId;
    if (requestId === null) {
      return this.props.children;
    }
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Text>{RENDER_FAILURE_MESSAGE}</Text>
        <Text selectable>{requestId}</Text>
      </View>
    );
  }
}
