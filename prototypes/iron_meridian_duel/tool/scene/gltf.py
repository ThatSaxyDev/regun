"""Minimal but complete GLB writer. No Blender, no external deps.

Writes glTF 2.0 binary with PBR materials (base colour, metallic-roughness,
normal, emissive), embedded PNG textures, flat-shaded triangle meshes.
"""

import json
import struct

FLOAT = 5126
UINT32 = 5125
ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963

WRAP = 10497
LINEAR = 9729
LINEAR_MIPMAP = 9987


def _pad(data, size=4):
    if len(data) % size:
        data.extend(b'\0' * (size - len(data) % size))
    return data


class Writer:
    def __init__(self):
        self.bin = bytearray()
        self.views = []
        self.accessors = []
        self.meshes = []
        self.nodes = []
        self.materials = []
        self.images = []
        self.textures = []
        self.samplers = [{
            'magFilter': LINEAR, 'minFilter': LINEAR_MIPMAP,
            'wrapS': WRAP, 'wrapT': WRAP,
        }]
        self.children = []

    # ---------------------------------------------------------------- buffers
    def _view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        view = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if target:
            view['target'] = target
        self.views.append(view)
        self.bin.extend(data)
        return len(self.views) - 1

    def _accessor(self, view, component, count, kind, minimum=None, maximum=None):
        acc = {
            'bufferView': view,
            'componentType': component,
            'count': count,
            'type': kind,
        }
        if minimum is not None:
            acc['min'] = minimum
            acc['max'] = maximum
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def attribute(self, rows, kind, components):
        """rows: sequence of float tuples."""
        data = bytearray()
        for row in rows:
            data.extend(struct.pack('<%df' % components, *row))
        view = self._view(data, ARRAY_BUFFER)
        if kind == 'VEC3':
            lo = [min(r[i] for r in rows) for i in range(components)]
            hi = [max(r[i] for r in rows) for i in range(components)]
            return self._accessor(view, FLOAT, len(rows), kind, lo, hi)
        return self._accessor(view, FLOAT, len(rows), kind)

    def indices(self, values):
        data = bytearray()
        for value in values:
            data.extend(struct.pack('<I', value))
        view = self._view(data, ELEMENT_ARRAY_BUFFER)
        return self._accessor(view, UINT32, len(values), 'SCALAR')

    # -------------------------------------------------------------- materials
    def texture(self, png, name):
        view = self._view(png)
        self.images.append({'bufferView': view, 'mimeType': 'image/png', 'name': name})
        self.textures.append({'sampler': 0, 'source': len(self.images) - 1})
        return len(self.textures) - 1

    def material(self, name, base=None, orm=None, normal=None, emissive=None,
                 emissive_tex=None, colour=(1, 1, 1), metallic=1.0,
                 roughness=1.0, alpha='OPAQUE', doublesided=False):
        pbr = {'metallicFactor': metallic, 'roughnessFactor': roughness}
        pbr['baseColorFactor'] = list(colour)[:3] + [colour[3] if len(colour) > 3 else 1.0]
        if base is not None:
            pbr['baseColorTexture'] = {'index': base}
        if orm is not None:
            pbr['metallicRoughnessTexture'] = {'index': orm}
        mat = {'name': name, 'pbrMetallicRoughness': pbr}
        if normal is not None:
            mat['normalTexture'] = {'index': normal, 'scale': 1.0}
        if emissive_tex is not None:
            mat['emissiveTexture'] = {'index': emissive_tex}
            mat['emissiveFactor'] = [1.0, 1.0, 1.0]
        elif emissive is not None:
            mat['emissiveFactor'] = list(emissive)
        if alpha != 'OPAQUE':
            mat['alphaMode'] = alpha
        if doublesided:
            mat['doubleSided'] = True
        self.materials.append(mat)
        return len(self.materials) - 1

    # ------------------------------------------------------------------ meshes
    def mesh(self, name, primitives, cache=None):
        """primitives: list of dict(material=index, verts, normals, uvs,
        tangents, indices). When cache is given, identical geometry reuses the
        same accessors so two team variants cost nothing extra."""
        out = []
        for prim in primitives:
            key = prim.get('key')
            if cache is not None and key is not None and key in cache:
                attrs = cache[key]
            else:
                attrs = {
                    'POSITION': self.attribute(prim['verts'], 'VEC3', 3),
                    'NORMAL': self.attribute(prim['normals'], 'VEC3', 3),
                    'TEXCOORD_0': self.attribute(prim['uvs'], 'VEC2', 2),
                }
                if prim.get('tangents'):
                    attrs['TANGENT'] = self.attribute(prim['tangents'], 'VEC4', 4)
                attrs['_indices'] = self.indices(prim['indices'])
                if cache is not None and key is not None:
                    cache[key] = attrs
            entry = {'attributes': {
                'POSITION': attrs['POSITION'],
                'NORMAL': attrs['NORMAL'],
                'TEXCOORD_0': attrs['TEXCOORD_0'],
            }, 'indices': attrs['_indices'], 'material': prim['material'], 'mode': 4}
            if 'TANGENT' in attrs:
                entry['attributes']['TANGENT'] = attrs['TANGENT']
            out.append(entry)
        self.meshes.append({'name': name, 'primitives': out})
        return len(self.meshes) - 1

    def node(self, name, mesh=None, children=None, translation=None, scale=None):
        node = {'name': name}
        if mesh is not None:
            node['mesh'] = mesh
        if children:
            node['children'] = children
        if translation is not None:
            node['translation'] = translation
        if scale is not None:
            node['scale'] = scale
        self.nodes.append(node)
        return len(self.nodes) - 1

    def root(self, index):
        self.children.append(index)

    # ------------------------------------------------------------------- write
    def write(self, path):
        gltf = {
            'asset': {'version': '2.0', 'generator': 'iron-meridian scene kit'},
            'scene': 0,
            'scenes': [{'nodes': self.children}],
            'nodes': self.nodes,
            'meshes': self.meshes,
            'materials': self.materials,
            'accessors': self.accessors,
            'bufferViews': self.views,
            'buffers': [{'byteLength': len(self.bin)}],
            'samplers': self.samplers,
        }
        if self.images:
            gltf['images'] = self.images
            gltf['textures'] = self.textures
        js = bytearray(json.dumps(gltf, separators=(',', ':')).encode())
        while len(js) % 4:
            js.extend(b' ')
        blob = bytearray(self.bin)
        while len(blob) % 4:
            blob.append(0)
        total = 12 + 8 + len(js) + 8 + len(blob)
        out = bytearray()
        out.extend(b'glTF')
        out.extend(struct.pack('<II', 2, total))
        out.extend(struct.pack('<I', len(js)))
        out.extend(b'JSON')
        out.extend(js)
        out.extend(struct.pack('<I', len(blob)))
        out.extend(b'BIN\0')
        out.extend(blob)
        with open(path, 'wb') as handle:
            handle.write(out)
        return len(out)
