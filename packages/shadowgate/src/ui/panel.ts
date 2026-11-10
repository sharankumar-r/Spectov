/**
 * Live Egress HUD Panel Stub
 */
export class EgressPanel {
  private mounted = false;

  public mount(): void {
    this.mounted = true;
  }

  public unmount(): void {
    this.mounted = false;
  }

  public isMounted(): boolean {
    return this.mounted;
  }
}
