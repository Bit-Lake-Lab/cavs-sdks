# cavs — renamed to cav-hub

The Python SDK for CAVS Hub is now **[`cav-hub`](https://pypi.org/project/cav-hub/)**:

```bash
pip uninstall cavs
pip install cav-hub
```

```python
from cav_hub import CAVS
```

The API is the same. This last release of `cavs` (0.4.0) only depends on `cav-hub`,
and `import cavs` keeps working with a `DeprecationWarning`, so code written for
`cavs` runs unchanged until you move it.

## License

Apache 2.0, see [LICENSE](https://github.com/Bit-Lake-Lab/cavs-sdks/blob/main/LICENSE).
