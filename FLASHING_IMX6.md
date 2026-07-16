# Flashing / owning the panel — NXP i.MX 6Solo procedure

Confirmed silicon (from the board): **NXP i.MX 6Solo** (Cortex-A9) · **512 MB
DDR3L** (2× Winbond W632GU6MB) · **~4 GB Toshiba eMMC** (THGBMDG5D1LBAIL) ·
**STM32L431** life-safety co-processor (leave it alone) · boots stock **Resideo**
firmware (almost certainly embedded Linux).

Everything below is ordered **least-destructive first**. The whole strategy
turns on one question the UART log answers: **is HAB secure boot open or
closed?**

> ⚠️ Golden rule: **get a full, hash-verified eMMC dump before you write a single
> block.** That image is your restore-to-factory insurance.

---

## Step 1 — capture the boot log (you're doing this now)

UART console on the `T.R.G.` header (T=TX→Flipper RX pin14, G=GND→pin8),
`115200 8N1`, power-cycle, capture from t=0. Pull these facts out of it:

- **HAB / secure boot:** grep the log for `HAB`, `hab`, `SEC`, `Authenticate`,
  `secure boot`. U-Boot often prints `Secure boot disabled` (= **HAB open**, the
  good case) or shows HAB events.
- **Bootloader:** `U-Boot 20xx.xx` and crucially the line
  `Hit any key to stop autoboot:` — if present, you can drop to a shell.
- **OS:** `Linux version …` (+ `bootargs`, rootfs) vs Android `init`.
- **Console:** does it end at a `=>` (U-Boot) or a `login:` / shell?

Paste it to me and I'll confirm which branch you're on. The rest of this doc is
the map.

---

## Step 2 (best path) — interrupt the STOCK U-Boot over UART

If the log shows `Hit any key to stop autoboot`, **mash a key** during that
window and you get the `=>` prompt. This is by far the cleanest route because
the stock bootloader **already contains the correct DDR init for this exact
board** — no USB tricks, no rebuilding anything.

At the `=>` prompt:

```text
=> hab_status            # "Secure boot disabled" => HAB OPEN (we can run our own code)
=> mmc dev 0             # select the eMMC
=> mmc info              # confirm ~4 GB, block count
=> mmc part              # partition table (rootfs / boot / etc.)
=> printenv              # bootcmd, bootargs -> reveals Linux vs Android, rootfs
```

### Dump the eMMC (non-destructive) via USB mass storage
With a USB cable from the panel's **USB-OTG** to your PC:

```text
=> ums 0 mmc 0           # exposes the whole eMMC as a USB disk to the host
```
On the host (Linux), it appears as e.g. `/dev/sdX`:
```bash
sudo dd if=/dev/sdX of=emmc-factory.img bs=4M status=progress conv=noerror,sync
sha256sum emmc-factory.img          # record it; dump again and compare
```
Store two copies. **Now** you have a safety net.

> No `ums`? Fall back to `mmc read <ram_addr> <blk#> <cnt>` in chunks + `tftpput`
> to a host, or dump partitions individually. Slower but works.

---

## Step 3 — decide from what you found

| Finding | What it means | Move |
|---|---|---|
| **HAB open** (`Secure boot disabled`) + U-Boot prompt | You fully own it | Install your own kernel/rootfs or just replace the userland UI → run the kiosk (Step 4) |
| **HAB open** but U-Boot autoboot locked | Owner-ish; needs SDP | Step 5 (SDP), then treat as HAB-open |
| **HAB closed** (signed boot enforced) | ROM/U-Boot reject unsigned images | You can still *read/dump*; to run code you'd need the signing key or a boot-ROM exploit → realistically **Reuse path** (Pi drives the panel), see main HARDWARE_IDENTIFICATION.md §6 |
| **Linux with a root shell reachable** (login/adb) | May not need to reflash at all | Copy the app on, run a loopback server + the panel's browser/WebView |

---

## Step 4 — if you own it: run the controller on the original board

You do **not** have to rebuild the whole OS. Two options, easiest first:

1. **Stay on stock Linux, swap the UI.** If the rootfs is writable and there's a
   browser/WebView engine present, drop this repo on the eMMC, serve it on
   `127.0.0.1:8000` (busybox httpd), and point the panel's browser at it on
   boot. Set `LOW_POWER: true` in `js/config.js`.
2. **Install a minimal mainline Linux.** i.MX6 Solo is fully supported by
   mainline U-Boot + Linux. Build a small image (Buildroot/Yocto) with
   `cog`/WPE WebKit + the kiosk kit (`kiosk/`), matching the panel's LCD timings
   (1024×600) from the stock `bootargs`/device tree you captured in Step 2.

Either way the display + touch are already wired to the i.MX6, so the panel's
own screen shows the controller. Use the `kiosk/` kit for autostart.

---

## Step 5 — if you need SDP (only if stock U-Boot is locked)

The i.MX6 boot ROM has a USB **Serial Download Protocol**. Tools:
- `imx_usb_loader` — <https://github.com/boundarydevices/imx_usb_loader>
- or NXP `uuu` (mfgtools) — <https://github.com/nxp-imx/mfgtools>

Enter SDP: strap **`BOOT_MODE[1:0] = 01`** (serial downloader) — find the boot-mode
pads/resistors near the SoC — or make the primary eMMC boot fail so the ROM
falls back. On the host:
```bash
lsusb | grep 15a2         # NXP/Freescale SDP shows as 15a2:0054 or 15a2:0061
sudo imx_usb u-boot-dtb.imx   # loads U-Boot into RAM, runs it (no eMMC write)
```
then use its `=>` console over UART exactly like Step 2.

> **The catch:** the U-Boot you SDP-load must init *this board's* DDR3L
> correctly (the DCD/DDR-calibration must match the Winbond layout). A generic
> i.MX6 Solo build may hang at DRAM init. This is exactly why **Step 2
> (interrupting the stock U-Boot, which already has the right DDR init) is
> strongly preferred** — only come here if the stock loader is locked.

---

## Safety checklist
- [ ] Full, **hash-verified eMMC dump** stored (2 copies) before any write.
- [ ] Power = clean ~9 V (you're on 12 V direct and it boots — watch the input
      regulator's heat on long sessions).
- [ ] LTE module unplugged; panel off any network that reaches Resideo/AlarmNet.
- [ ] Don't touch the **STM32L431** — that's the certified alarm MCU, irrelevant
      to the UI and not worth the risk.
- [ ] If HAB is closed and you have no key/exploit: **stop**, keep factory image,
      go the Pi-reuse path. Not a failure — it's the expected UL-panel outcome.
