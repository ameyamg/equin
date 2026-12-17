"""The speech host's scheduling tier: a person is waiting on every frame it
makes (their words appearing, a voice speaking), so it runs at the tier the
OS gives a GUI app's interactive work, not beside the machine's bulk work.

Measured in stage 0 of the voice mode (research/2026-12-17-conversations-
voice-mode.md): at load average 45–61 Phonon took up to 6 s to first audio and
160 s for one 7 s sentence, Parakeet's 300 ms step p95 15.8 s — the GPU work
per step is milliseconds, the threads waited for a CPU. Default-priority
threads compete equally with every build and agent; user-interactive QoS
threads are scheduled ahead of them.

- `leave_darwin_background()`: out of darwinbg for the process, so a host
  spawned by a backend still in its background boot is not throttled
  (spawn-priority's `leaveDarwinBackground`, from inside: only a self write
  takes).
- `boost_thread()`: the calling thread at QOS_CLASS_USER_INTERACTIVE
  (spawn-priority's `boostInteractiveQos`) — called by the loop thread and
  by each engine thread as it starts.

Both are no-ops off macOS and say so.
"""

import ctypes
import ctypes.util
import sys

#: sys/qos.h
QOS_CLASS_USER_INTERACTIVE = 0x21
#: sys/resource.h
PRIO_DARWIN_PROCESS = 4

_libc = ctypes.CDLL(ctypes.util.find_library("c"), use_errno=True) if sys.platform == "darwin" else None


def leave_darwin_background() -> str:
    """Clears this process's darwinbg state; answers the state read back."""
    if _libc is None:
        return "unsupported"
    _libc.setpriority(PRIO_DARWIN_PROCESS, 0, 0)
    # getpriority answers 1 while darwinbg (0 otherwise).
    return "darwinbg" if _libc.getpriority(PRIO_DARWIN_PROCESS, 0) == 1 else "foreground"


def boost_thread() -> str:
    """Raises the calling thread to user-interactive QoS; answers the outcome."""
    if _libc is None:
        return "unsupported"
    rc = _libc.pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0)
    if rc != 0:
        raise OSError(rc, "pthread_set_qos_class_self_np(USER_INTERACTIVE) failed")
    return "user-interactive"
