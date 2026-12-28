import struct
import unittest
import zlib
import reference


def stream(kind=0, pixel=b'\xff\0\0'):
    raw=pixel*30
    head=bytearray(40)
    head[:4]=b"PSEQ"
    head[7]=2
    struct.pack_into("<H",head,4,40)
    struct.pack_into("<II",head,10,3,30)
    head[18]=25
    head[20]=kind
    if kind:
        if kind==2:
            raw=zlib.compress(raw)
        else:
            from compression import zstd
            raw=zstd.compress(raw)
        head[21]=1
        struct.pack_into("<II",head,32,0,len(raw))
    return bytes(head)+raw


class ReferenceTests(unittest.TestCase):
    def test_uncompressed(self):
        self.assertEqual(reference.measure(stream())["hues"],[0])

    def test_black(self):
        self.assertEqual(reference.measure(stream(pixel=bytes(3)))["coverage"],0)

    def test_deflate(self):
        self.assertEqual(reference.measure(stream(2)),reference.measure(stream()))

    def test_zstd(self):
        try:
            from compression import zstd
        except ImportError:
            self.skipTest("Zstandard unavailable")
        self.assertEqual(reference.measure(stream(1)),reference.measure(stream()))

    def test_incomplete(self):
        for data in [b"",stream()[:-1],stream(2)[:-2]]:
            with self.assertRaises(ValueError):
                reference.measure(data)

    def test_limit(self):
        data=bytearray(stream())
        struct.pack_into("<I",data,10,2**31)
        with self.assertRaises(ValueError):
            reference.measure(data)
