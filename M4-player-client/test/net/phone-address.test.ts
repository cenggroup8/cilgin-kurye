// M4-3 (#45): the address and QR code of the development server for a phone.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import QRCode from "qrcode";
import { phoneAddresses, phoneUrl, qrTerminal, type Interfaces } from "../../tools/phone-address.ts";

const v4 = (address: string, internal = false) => ({ family: "IPv4", address, internal });

describe("phone address", () => {
  it("puts the Wi-Fi adapter first, before WSL, Hyper-V and VirtualBox", () => {
    const list: Interfaces = {
      "vEthernet (WSL)": [v4("172.27.48.1")],
      "VirtualBox Host-Only Network": [v4("192.168.56.1")],
      "Wi-Fi": [v4("192.168.111.2"), { family: "IPv6", address: "fe80::1", internal: false }],
      "Loopback Pseudo-Interface 1": [v4("127.0.0.1", true)],
    };
    const found = phoneAddresses(list);
    assert.deepEqual(found[0], { name: "Wi-Fi", address: "192.168.111.2" });
    assert.deepEqual(found.map((a) => a.address).sort(), ["172.27.48.1", "192.168.111.2", "192.168.56.1"]);
  });

  it("takes the iPhone hotspot address (172.20.10.x) on the Wi-Fi adapter", () => {
    const list: Interfaces = { "vEthernet (Default Switch)": [v4("172.18.0.1")], "Wi-Fi": [v4("172.20.10.3")] };
    assert.equal(phoneAddresses(list)[0]!.address, "172.20.10.3");
  });

  it("without a known name, a home network address comes before others", () => {
    const list: Interfaces = { eth1: [v4("100.64.0.5")], eth0: [v4("10.0.0.7")], eth2: [v4("192.168.1.20")] };
    assert.deepEqual(phoneAddresses(list).map((a) => a.address), ["192.168.1.20", "10.0.0.7", "100.64.0.5"]);
  });

  it("leaves out loopback, IPv6 and addresses without a network (169.254.x.x)", () => {
    const list: Interfaces = { "Wi-Fi": [v4("169.254.10.2"), { family: 6, address: "::1", internal: true }], lo: [v4("127.0.0.1", true)] };
    assert.deepEqual(phoneAddresses(list), []);
  });

  it("the page address carries the game code like the QR code of M2", () => {
    assert.equal(phoneUrl("192.168.1.20", 5173, "123456"), "http://192.168.1.20:5173/?code=123456");
    assert.equal(phoneUrl("192.168.1.20", 5173), "http://192.168.1.20:5173/");
  });

  it("makes a terminal QR code that depends on the address", async () => {
    const url = phoneUrl("192.168.1.20", 5173, "123456");
    const text = await qrTerminal(url);
    // Small mode: two rows of modules per line, so about half as many lines as the code is wide.
    const size = QRCode.create(url, {}).modules.size;
    assert.ok(text.trimEnd().split("\n").length >= size / 2, `${size} modules wide`);
    assert.notEqual(text, await qrTerminal(phoneUrl("192.168.1.21", 5173, "123456")));
  });
});
