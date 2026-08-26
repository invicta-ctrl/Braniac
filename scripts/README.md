# Local Lifecycle Scripts

This directory is reserved for Braniac-owned installation, start/stop/status, doctor, verification, and later repair/uninstall helpers.

Scripts must operate only on exact Braniac-owned targets and must not broadly kill processes, clean repositories, expose secrets, or weaken authorization boundaries.

The active private-alpha specification requires a Windows-first lifecycle. The implementation agent should create the actual scripts together with the runtime so their behavior can be verified end-to-end rather than adding nonfunctional placeholders.
