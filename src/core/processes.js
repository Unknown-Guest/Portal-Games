// Every running program and the file it was started from. Windows only.
function processes() {
  const koffi = require('koffi');
  const psapi = koffi.load('psapi.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const EnumProcesses = psapi.func('bool __stdcall EnumProcesses(_Out_ uint32_t *ids, uint32_t size, _Out_ uint32_t *used)');
  const OpenProcess = kernel32.func('void * __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)');
  const CloseHandle = kernel32.func('bool __stdcall CloseHandle(void *handle)');
  const QueryName = kernel32.func('bool __stdcall QueryFullProcessImageNameW(void *process, uint32_t flags, _Out_ uint16_t *name, _Inout_ uint32_t *size)');
  return () => {
    const ids = new Uint32Array(8192), used = [0], found = [];
    if (!EnumProcesses(ids, ids.byteLength, used)) return found;
    const name = new Uint16Array(1024);
    for (const pid of ids.subarray(0, used[0] / 4)) {
      // 0x1000 asks only for limited information: nothing inside the program can be read or changed.
      const handle = pid && OpenProcess(0x1000, false, pid);
      if (!handle) continue;
      const size = [name.length];
      if (QueryName(handle, 0, name, size)) found.push({ pid, path: String.fromCharCode(...name.subarray(0, size[0])) });
      CloseHandle(handle);
    }
    return found;
  };
}
module.exports = { processes };
