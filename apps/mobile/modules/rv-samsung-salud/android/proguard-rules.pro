# Samsung Health Data SDK: su DataBinderMapperImpl referencia data binding, que
# no se usa (no trae layouts). Sin esto, R8 falla en release por clases ausentes.
-dontwarn androidx.databinding.**
