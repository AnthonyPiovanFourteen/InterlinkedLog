<?php

return [
    // Fator de cubagem rodoviário padrão (kg/m³). A cotação usa
    // max(peso real, volume × fator) apenas quando há itens com dimensões;
    // cotações antigas continuam usando o peso informado.
    'cubage_factor' => (float) env('QUOTATION_CUBAGE_FACTOR', 300),
];
