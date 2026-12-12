#!/usr/bin/env python3
# @file scripts/zipalign.py
# @description 纯 Python 的 zipalign 替代，供 aarch64 环境做 4 字节对齐
# @version 1.0.1
"""纯 Python 实现的 zipalign（aarch64 Termux 无原生 zipalign 时的替代）。

背景
----
Android SDK Build-Tools 里的 `zipalign` 只有 x86-64 ELF，在 aarch64 Android
上无法执行（`ELF ... x86-64` 直接报 exec format error）。Termux 的
`zipalign` deb 实际是 `android-tools` 包，不含 zipalign 二进制。

未对齐的后果
------------
APK 里 STORED（未压缩）条目（典型如 classes*.dex、assets/dexopt/*.prof）
如果数据起始偏移不是 4 字节对齐，ART 无法 mmap 直接映射，只能解压到内存，
表现为冷启动变慢、dex2oat 产物无法复用。

对齐原理
--------
ZIP 每个条目 local header 结构固定：
    [30 字节固定头][filename][extra field][数据]
要保证「数据」起始偏移是 4 的倍数，就用 extra field 做填充：
    extra = [ID(2)][size(2)][padding(size 字节)]
即 len(extra) = 4 + pad。

用法
----
    python3 zipalign.py <输入.apk> <输出.apk>
    python3 zipalign.py -c <apk>          # 仅检查，不写出

注意：重写 zip 会使已有的 v1 签名（META-INF/*.SF|*.RSA|*.DSA|MANIFEST.MF）
失效，因此本脚本会主动丢弃这些条目；对齐后必须重新用 apksigner 签名。
"""
import struct
import sys
import zipfile

ALIGN = 4
# v1 签名相关条目，重写 zip 后必然失效，直接丢弃（apksigner 会重新生成）
V1_SIGNATURES = ("META-INF/MANIFEST.MF",)


def _is_v1_sig(name: str) -> bool:
    upper = name.upper()
    if not upper.startswith("META-INF/"):
        return False
    return upper.endswith((".SF", ".RSA", ".DSA", ".EC")) or upper in V1_SIGNATURES


def check(apk: str) -> int:
    """检查数据偏移是否 4 字节对齐，返回未对齐条目数。"""
    bad = []
    with zipfile.ZipFile(apk, "r") as z:
        for info in z.infolist():
            data_off = (
                info.header_offset
                + 30
                + len(info.filename.encode("utf-8"))
                + len(info.extra)
            )
            if data_off % ALIGN != 0:
                bad.append((info.filename, data_off % ALIGN, info.compress_type))
    total = len(zipfile.ZipFile(apk, "r").infolist())
    print(f"[检查] 共 {total} 个条目，未 {ALIGN} 字节对齐 {len(bad)} 个")
    for name, rem, ctype in bad[:10]:
        kind = "STORED" if ctype == zipfile.ZIP_STORED else "DEFLATED"
        print(f"  - {name}  offset%{ALIGN}={rem}  ({kind})")
    if len(bad) > 10:
        print(f"  ... 另有 {len(bad) - 10} 个")
    return len(bad)


def align(src: str, dst: str) -> None:
    """重写 zip，使每个条目的数据起始偏移按 ALIGN 对齐。"""
    dropped = 0
    with zipfile.ZipFile(src, "r") as zin, zipfile.ZipFile(dst, "w") as zout:
        for info in zin.infolist():
            if _is_v1_sig(info.filename):
                dropped += 1
                continue

            data = zin.read(info.filename)
            name_len = len(info.filename.encode("utf-8"))
            # 该条目 local header 即将写入的位置
            header_off = zout.fp.tell()
            base = header_off + 30 + name_len
            if base % ALIGN == 0:
                extra = b""
            else:
                # extra 自身占 4 字节（ID+size），再补 pad 使数据对齐
                pad = (ALIGN - (base + 4) % ALIGN) % ALIGN
                extra = struct.pack("<HH", 0xD935, pad) + b"\x00" * pad

            zi = zipfile.ZipInfo(info.filename, info.date_time)
            zi.compress_type = info.compress_type
            zi.external_attr = info.external_attr
            zi.internal_attr = info.internal_attr
            zi.create_system = info.create_system
            # 保留原 extra 里除对齐填充外的自定义字段会破坏偏移计算，
            # APK 场景下原 extra 无业务语义（多为 unix 权限/时间戳），直接重算。
            zi.extra = extra
            zout.writestr(zi, data)

    print(f"[对齐] 写出 {dst}，丢弃 v1 签名条目 {dropped} 个")
    print("[对齐] 下一步必须用 apksigner 重新签名")


def main() -> int:
    argv = sys.argv[1:]
    if len(argv) == 2 and argv[0] in ("-c", "--check"):
        return 1 if check(argv[1]) else 0
    if len(argv) == 2:
        align(argv[0], argv[1])
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
