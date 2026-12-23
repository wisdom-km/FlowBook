import { REASON, domainError, err, type DomainError, type Result } from "@flowbook/core";

let held = false;

export function withBackupLock<T>(work: () => Result<T, DomainError>): Result<T, DomainError> {
  if (held) {
    return err(domainError(REASON.archiveRejected, "已有备份或恢复在进行，请稍后再试。"));
  }
  held = true;
  try {
    return work();
  } finally {
    held = false;
  }
}
