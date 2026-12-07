/**
 * True while a process with this PID exists (`process.kill(pid, 0)`: OpenProcess, no signal
 * sent; EPERM means it exists but is not ours to signal). Cheap, so `down` can poll it.
 */
export const isProcessAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};
