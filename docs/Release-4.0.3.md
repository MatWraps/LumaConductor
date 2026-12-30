# LumaConductor 4.0.3

This release fixes large layouts that would not open.

- LumaConductor now supports up to 500,000 selected lights, up from 100,000.
- Only the props in your selected preview count. Before, every prop in the layout file counted, including previews you were not using.
- If a preview is still over the limit, the props that do not fit are turned off or skipped and listed in Models. The rest of the layout still opens. A single prop over 500,000 lights is not supported.
- Refreshing a layout or applying a saved design no longer turns on props you had not selected. If the chosen preview is empty, LumaConductor shows one other preview and tells you which one.

Very large displays open and generate, but the on-screen preview runs slower. Exact exports are also large: about 8 GB for a full song at 300,000 lights. Try a short export first.
